import mongoose, { Types } from 'mongoose';
import { StatusCodes } from 'http-status-codes';
import { AppError } from '@/utils/AppError';
import { ShopProduct, ShopOrder } from '../shop.model';
import { User } from '@/modules/user/user.model';
import { getStripeClient } from '@/config/stripe';
import { env } from '@/config/env';
import { logger } from '@/utils/logger';
import { AcademyProfile, AcademyFeePayment } from '@/modules/academy/academy.model';
import { academyStripeConnectService } from '@/modules/academy/services/academy-stripe-connect.service';
import { shopCartService } from './shop-cart.service';
import { notificationService } from '@/modules/notification/notification.service';

export class ShopOrderService {
  async createOrder(userId: string, payload: any) {
    let orderItems = payload.items;
    if (!orderItems || !Array.isArray(orderItems) || orderItems.length === 0) {
      const userCart = await shopCartService.getCart(userId);
      if (!userCart.items || userCart.items.length === 0) {
        throw new AppError(StatusCodes.BAD_REQUEST, 'Cart is empty. Please add items to checkout.');
      }
      orderItems = userCart.items.map((it: any) => ({
        productId: it.productId,
        quantity: it.quantity,
        size: it.size,
        color: it.color,
      }));
    }

    const user = await User.findById(userId).lean();
    if (!user) {
      throw new AppError(StatusCodes.NOT_FOUND, 'User not found');
    }

    const validatedItems: any[] = [];
    let calculatedTotal = 0;
    const academyIdsSet = new Set<string>();

    for (const item of orderItems) {
      const product = await ShopProduct.findById(item.productId);
      if (!product) {
        throw new AppError(StatusCodes.NOT_FOUND, `Product not found with ID: ${item.productId}`);
      }

      if (product.academyId) {
        academyIdsSet.add(product.academyId.toString());
      } else if (product.userId) {
        const acadByUser = await AcademyProfile.findOne({ userId: product.userId }).select('_id');
        if (acadByUser) {
          academyIdsSet.add(acadByUser._id.toString());
        }
      }

      const requestedQty = Number(item.quantity) || 1;
      const currentStock = typeof product.stockQuantity === 'number' ? product.stockQuantity : 0;
      if (currentStock < requestedQty) {
        throw new AppError(
          StatusCodes.BAD_REQUEST,
          `"${product.productName}" is out of stock or insufficient quantity (Available: ${currentStock}, Requested: ${requestedQty})`,
        );
      }

      const unitPrice =
        typeof product.salePrice === 'number' && product.salePrice > 0
          ? product.salePrice
          : product.regularPrice || product.price || Number(item.price) || 0;

      const roundedUnitPrice = Math.round(unitPrice * 100) / 100;
      calculatedTotal += roundedUnitPrice * requestedQty;

      validatedItems.push({
        productId: product._id,
        productName: product.productName,
        productImage: product.productImage || (product.images && product.images[0]) || '',
        quantity: requestedQty,
        price: roundedUnitPrice,
        size: item.size || (product.availableSizes && product.availableSizes[0]) || '',
        color: item.color || (product.availableColors && product.availableColors[0]) || '',
      });
    }

    calculatedTotal = Math.round(calculatedTotal * 100) / 100;

    // Generate unique order number
    const count = await ShopOrder.countDocuments();
    const orderNumber = `ORD-${new Date().getFullYear()}-${(count + 1).toString().padStart(5, '0')}`;

    // Resolve Academy's Connected Stripe Account for direct payment deposit
    let academyStripeAccountId: string | null = null;
    const singleAcademyId =
      academyIdsSet.size === 1
        ? Array.from(academyIdsSet)[0]
        : payload.academyId && Types.ObjectId.isValid(payload.academyId)
          ? String(payload.academyId)
          : null;

    if (singleAcademyId) {
      academyStripeAccountId =
        await academyStripeConnectService.getActiveConnectedStripeAccountId(singleAcademyId);
    }

    // Step 2: Create Stripe Checkout Session
    const stripe = getStripeClient();
    const clientBaseUrl = (
      env.CLIENT_URL ||
      process.env.CLIENT_URL ||
      'http://localhost:3000'
    ).replace(/\/$/, '');
    const successUrl = `${clientBaseUrl}/shop/order-success?session_id={CHECKOUT_SESSION_ID}&orderNumber=${orderNumber}`;
    const cancelUrl = `${clientBaseUrl}/shop/cart`;

    const stripeLineItems = validatedItems.map((it: any) => ({
      price_data: {
        currency: 'usd',
        product_data: {
          name: it.productName + (it.size ? ` (Size: ${it.size})` : ''),
          images: it.productImage ? [it.productImage] : [],
        },
        unit_amount: Math.round(it.price * 100),
      },
      quantity: it.quantity,
    }));

    const session = await stripe.checkout.sessions.create({
      line_items: stripeLineItems,
      mode: 'payment',
      customer_email: user.email,
      success_url: successUrl,
      cancel_url: cancelUrl,
      ...(academyStripeAccountId
        ? {
            payment_intent_data: {
              transfer_data: {
                destination: academyStripeAccountId,
              },
            },
          }
        : {}),
      metadata: {
        paymentType: 'SHOP_ORDER',
        type: 'SHOP_ORDER',
        orderNumber,
        userId: user._id.toString(),
        academyId: singleAcademyId || '',
        directDestinationCharge: academyStripeAccountId ? 'true' : 'false',
      },
    });

    // Create Order with PENDING status
    const order = await ShopOrder.create({
      userId: user._id,
      ...(singleAcademyId ? { academyId: singleAcademyId } : {}),
      orderNumber,
      items: validatedItems.map((it) => ({
        productId: it.productId,
        quantity: it.quantity,
        price: it.price,
        size: it.size,
        color: it.color,
      })),
      totalAmount: calculatedTotal,
      paymentStatus: 'PENDING',
      orderStatus: 'PROCESSING',
      stripeSessionId: session.id,
      checkoutUrl: session.url,
      shippingAddress: payload.shippingAddress || '',
    });

    const orderObj = order.toObject();
    return {
      ...orderObj,
      currency: 'USD',
      sessionId: session.id,
    };
  }

  async handleShopOrderStripeWebhook(sessionObject: any) {
    const orderNumber = sessionObject?.metadata?.orderNumber;
    const orderId = sessionObject?.metadata?.orderId;
    const stripeSessionId = sessionObject?.id;

    logger.info(
      `Processing Shop Order Stripe Webhook: session=${stripeSessionId}, orderNumber=${orderNumber}`,
    );

    const query: any = {};
    if (orderId && Types.ObjectId.isValid(orderId)) {
      query.$or = [{ _id: orderId }, { stripeSessionId }, { orderNumber }];
    } else if (orderNumber) {
      query.$or = [{ orderNumber }, { stripeSessionId }];
    } else if (stripeSessionId) {
      query.stripeSessionId = stripeSessionId;
    } else {
      logger.warn('Shop Order Webhook: No identifier found in session object');
      return null;
    }

    const existingOrder = await ShopOrder.findOne(query);
    if (!existingOrder) {
      logger.warn(`Shop Order Webhook: Order not found for session ${stripeSessionId}`);
      return null;
    }

    // IDEMPOTENCY CHECK 1: If order is already PAID, return immediately to prevent duplicate side effects
    if (existingOrder.paymentStatus === 'PAID') {
      logger.info(
        `Shop Order ${existingOrder.orderNumber} is already marked as PAID. Idempotency guaranteed.`,
      );
      return existingOrder;
    }

    // ACID TRANSACTION: Atomically mark order as PAID and deduct inventory
    const mongoSession = await mongoose.startSession();
    let updatedOrder: any;

    try {
      mongoSession.startTransaction();

      // Atomic compare-and-swap idempotency
      updatedOrder = await ShopOrder.findOneAndUpdate(
        {
          _id: existingOrder._id,
          paymentStatus: { $ne: 'PAID' },
        },
        {
          $set: {
            paymentStatus: 'PAID',
            orderStatus: 'PROCESSING',
            paidAt: new Date(),
            checkoutUrl: null, // Clear checkoutUrl once paid
            ...(sessionObject.payment_intent
              ? { stripePaymentIntentId: String(sessionObject.payment_intent) }
              : {}),
          },
        },
        { session: mongoSession, new: true },
      );

      // If null, another concurrent request already transitioned this order to PAID
      if (!updatedOrder) {
        await mongoSession.abortTransaction();
        return ShopOrder.findById(existingOrder._id);
      }

      // Deduct stock for each purchased product inside the transaction
      for (const item of updatedOrder.items) {
        const product = await ShopProduct.findById(item.productId).session(mongoSession);
        if (product) {
          const newQty = Math.max(0, (product.stockQuantity || 0) - item.quantity);
          product.stockQuantity = newQty;
          product.stockStatus = newQty > 0 ? 'IN_STOCK' : 'OUT_OF_STOCK';
          await product.save({ session: mongoSession });
          logger.info(
            `ACID Transaction: Deducted stock for product "${product.productName}". Remaining: ${newQty}`,
          );
        }
      }

      await mongoSession.commitTransaction();
      logger.info(
        `ACID Transaction committed: Shop Order ${updatedOrder.orderNumber} paid and inventory updated!`,
      );

      // Clear the buyer's cart after successful payment
      if (updatedOrder?.userId) {
        await shopCartService.clearCart(updatedOrder.userId.toString()).catch(() => {});
      }

      // Notify buyer: order confirmed
      if (updatedOrder?.userId) {
        const buyerId = updatedOrder.userId.toString();
        await notificationService
          .createNotification({
            recipientId: buyerId,
            recipientRole: 'PARENT',
            title: 'Order Confirmed ✅',
            message: `Your order #${updatedOrder.orderNumber} has been confirmed and payment received ($${Number(updatedOrder.totalAmount).toFixed(2)}). We'll notify you when it ships.`,
            type: 'ORDER_CONFIRMED',
            data: {
              orderId: updatedOrder._id,
              orderNumber: updatedOrder.orderNumber,
              amount: updatedOrder.totalAmount,
            },
          })
          .catch(() => {});
      }
    } catch (txnError: any) {
      if (mongoSession.inTransaction()) {
        await mongoSession.abortTransaction();
      }

      // Standalone MongoDB fallback if transactions are unsupported on local dev node
      if (
        txnError?.message?.includes('replica set') ||
        txnError?.message?.includes('standalone') ||
        txnError?.message?.includes('Transactions are not supported')
      ) {
        logger.warn(
          'Transactions unsupported on standalone MongoDB. Executing atomic fallback with idempotency...',
        );
        updatedOrder = await ShopOrder.findOneAndUpdate(
          { _id: existingOrder._id, paymentStatus: { $ne: 'PAID' } },
          {
            $set: {
              paymentStatus: 'PAID',
              orderStatus: 'PROCESSING',
              paidAt: new Date(),
              checkoutUrl: null,
              ...(sessionObject.payment_intent
                ? { stripePaymentIntentId: String(sessionObject.payment_intent) }
                : {}),
            },
          },
          { new: true },
        );

        if (updatedOrder) {
          for (const item of updatedOrder.items) {
            try {
              const product = await ShopProduct.findById(item.productId);
              if (product) {
                const newQty = Math.max(0, (product.stockQuantity || 0) - item.quantity);
                product.stockQuantity = newQty;
                product.stockStatus = newQty > 0 ? 'IN_STOCK' : 'OUT_OF_STOCK';
                await product.save();
              }
            } catch (err: any) {
              logger.error(
                `Stock update error on product ${item.productId}: ${err?.message || err}`,
              );
            }
          }

          // Clear the buyer's cart after successful payment (standalone fallback)
          if (updatedOrder.userId) {
            await shopCartService.clearCart(updatedOrder.userId.toString()).catch(() => {});
          }

          // Notify buyer: order confirmed (standalone fallback)
          if (updatedOrder.userId) {
            const buyerId = updatedOrder.userId.toString();
            await notificationService
              .createNotification({
                recipientId: buyerId,
                recipientRole: 'PARENT',
                title: 'Order Confirmed ✅',
                message: `Your order #${updatedOrder.orderNumber} has been confirmed and payment received ($${Number(updatedOrder.totalAmount).toFixed(2)}). We'll notify you when it ships.`,
                type: 'ORDER_CONFIRMED',
                data: {
                  orderId: updatedOrder._id,
                  orderNumber: updatedOrder.orderNumber,
                  amount: updatedOrder.totalAmount,
                },
              })
              .catch(() => {});
          }
        }
      } else {
        logger.error(
          `Transaction failed in handleShopOrderStripeWebhook: ${txnError?.message || txnError}`,
        );
        throw txnError;
      }
    } finally {
      await mongoSession.endSession();
    }

    // Build academy → revenue map (used for both Stripe transfer and AcademyFeePayment record)
    if (updatedOrder) {
      try {
        const academyShareMap = new Map<string, number>();

        // Primary: use academyId stored on the order itself
        const orderAcadId = (updatedOrder as any).academyId?.toString();
        if (orderAcadId) {
          const totalAmount = Number(updatedOrder.totalAmount) || 0;
          if (totalAmount > 0) academyShareMap.set(orderAcadId, totalAmount);
        } else {
          // Fallback: resolve academy from each product
          for (const item of updatedOrder.items) {
            const prod = await ShopProduct.findById(item.productId).lean();
            if (prod) {
              let acadId = prod.academyId?.toString();
              if (!acadId && prod.userId) {
                const acadDoc = await AcademyProfile.findOne({ userId: prod.userId })
                  .select('_id')
                  .lean();
                if (acadDoc) acadId = acadDoc._id.toString();
              }
              if (acadId) {
                const lineTotal = (Number(item.price) || 0) * (Number(item.quantity) || 1);
                academyShareMap.set(acadId, (academyShareMap.get(acadId) || 0) + lineTotal);
              }
            }
          }
        }

        for (const [acadId, amount] of academyShareMap.entries()) {
          if (amount <= 0) continue;

          // 1. Stripe transfer (only when not already done via directDestinationCharge)
          if (sessionObject?.metadata?.directDestinationCharge !== 'true') {
            void academyStripeConnectService.transferCommissionToAcademy(
              acadId,
              parseFloat(amount.toFixed(2)),
              `Direct Academy Shop Order Revenue (${updatedOrder.orderNumber})`,
            );
          }

          // 2. Record shop sale in AcademyFeePayment so it shows in Academy Fees & Payments
          await AcademyFeePayment.create({
            academyId: acadId,
            feeType: 'Shop Sale',
            amount: parseFloat(amount.toFixed(2)),
            paymentDate: updatedOrder.paidAt || new Date(),
            status: 'PAID',
            paymentMethod: 'STRIPE',
            transactionId: updatedOrder.stripePaymentIntentId || updatedOrder.stripeSessionId || '',
            notes: `Shop Order #${updatedOrder.orderNumber}`,
          });

          // 3. Notify the academy about the new paid order
          const acadProfile = await AcademyProfile.findById(acadId).select('userId').lean();
          const acadUserId = (acadProfile as any)?.userId?.toString();
          if (acadUserId) {
            await notificationService
              .createNotification({
                recipientId: acadUserId,
                recipientRole: 'ACADEMY',
                title: 'New Shop Order Received 🛒',
                message: `A new order #${updatedOrder.orderNumber} has been placed and payment confirmed ($${parseFloat(amount.toFixed(2)).toFixed(2)}). Check your orders to process it.`,
                type: 'ORDER_CONFIRMED',
                data: {
                  orderId: updatedOrder._id,
                  orderNumber: updatedOrder.orderNumber,
                  amount,
                },
              })
              .catch(() => {});
          }
        }
      } catch (err: any) {
        logger.error({ err }, 'Error recording ShopOrder revenue for Academy');
      }
    }

    return updatedOrder || ShopOrder.findById(existingOrder._id);
  }

  async verifyOrderPayment(orderIdOrNumber: string, sessionId?: string) {
    const query: any = {};
    if (Types.ObjectId.isValid(orderIdOrNumber)) {
      query.$or = [{ _id: orderIdOrNumber }, { orderNumber: orderIdOrNumber }];
    } else if (orderIdOrNumber) {
      query.orderNumber = orderIdOrNumber;
    }
    if (sessionId) {
      if (query.$or) query.$or.push({ stripeSessionId: sessionId });
      else query.stripeSessionId = sessionId;
    }

    const order = await ShopOrder.findOne(query).populate('items.productId');
    if (!order) {
      throw new AppError(StatusCodes.NOT_FOUND, 'Order not found');
    }

    // If order is already PAID, return it without checkoutUrl
    if (order.paymentStatus === 'PAID') {
      const orderObj = order.toObject();
      delete (orderObj as any).checkoutUrl;
      return orderObj;
    }

    // Verify directly with Stripe API
    const targetSessionId = sessionId || order.stripeSessionId;
    if (!targetSessionId) {
      throw new AppError(
        StatusCodes.BAD_REQUEST,
        'Stripe checkout session ID is missing for this order',
      );
    }

    const stripe = getStripeClient();
    const session = await stripe.checkout.sessions.retrieve(targetSessionId);
    if (!session) {
      throw new AppError(StatusCodes.NOT_FOUND, 'Stripe checkout session not found');
    }

    // If payment is not completed on Stripe, THROW ERROR!
    if (session.payment_status !== 'paid') {
      throw new AppError(
        StatusCodes.PAYMENT_REQUIRED,
        `Payment has not been completed yet on Stripe (Current status: ${session.payment_status.toUpperCase()}). Please complete payment at the checkout URL first.`,
      );
    }

    // Payment is verified as 'paid' on Stripe: Fulfill order via ACID transaction
    await this.handleShopOrderStripeWebhook(session);

    const verifiedOrder = await ShopOrder.findById(order._id).populate('items.productId');
    const orderObj = verifiedOrder ? verifiedOrder.toObject() : order.toObject();
    delete (orderObj as any).checkoutUrl;
    return orderObj;
  }

  async getUserOrders(userId: string) {
    const userConditions: any[] = [];
    if (Types.ObjectId.isValid(userId)) {
      userConditions.push({ userId: new Types.ObjectId(userId) });
    }
    userConditions.push({ userId });

    return ShopOrder.find({ $or: userConditions })
      .populate('items.productId')
      .sort({ createdAt: -1 });
  }

  async getAcademyOrders(
    academyUserId: string,
    query: { status?: string; orderStatus?: string; page?: string; limit?: string } = {},
  ) {
    // Resolve academy profile to get both userId and academyId
    const academyProfile = await AcademyProfile.findOne({
      $or: [
        ...(Types.ObjectId.isValid(academyUserId)
          ? [
              { userId: new Types.ObjectId(academyUserId) },
              { _id: new Types.ObjectId(academyUserId) },
            ]
          : []),
        { userId: academyUserId },
      ],
    })
      .select('_id userId')
      .lean();

    const userIdObj = Types.ObjectId.isValid(academyUserId)
      ? new Types.ObjectId(academyUserId)
      : null;
    const academyIdObj = academyProfile ? (academyProfile as any)._id : null;

    // Find all products by this academy via userId OR academyId (for product-based fallback)
    const productFilter: any = { $or: [] };
    if (userIdObj) productFilter.$or.push({ userId: userIdObj });
    if (academyIdObj) productFilter.$or.push({ academyId: academyIdObj });

    const academyProducts = productFilter.$or.length
      ? await ShopProduct.find(productFilter).select('_id').lean()
      : [];
    const productIds = academyProducts.map((p) => p._id);

    // Build order filter: match by stored academyId (new orders) OR by product membership (legacy)
    const orderConditions: any[] = [];
    if (academyIdObj) orderConditions.push({ academyId: academyIdObj });
    if (productIds.length) orderConditions.push({ 'items.productId': { $in: productIds } });

    if (!orderConditions.length) {
      return { orders: [], meta: { page: 1, limit: 10, total: 0, totalPages: 1 } };
    }

    const filter: any = { $or: orderConditions };

    if (query.status) filter.paymentStatus = query.status.toUpperCase();
    if (query.orderStatus) filter.orderStatus = query.orderStatus.toUpperCase();

    const page = Math.max(1, parseInt(query.page || '1', 10));
    const limit = Math.max(1, Math.min(100, parseInt(query.limit || '20', 10)));
    const skip = (page - 1) * limit;

    const [total, orders] = await Promise.all([
      ShopOrder.countDocuments(filter),
      ShopOrder.find(filter)
        .populate('items.productId', 'productName images price slug')
        .populate('userId', 'name email avatar phone')
        .sort({ createdAt: -1 })
        .skip(skip)
        .limit(limit)
        .lean(),
    ]);

    return {
      orders,
      meta: { page, limit, total, totalPages: Math.ceil(total / limit) || 1 },
    };
  }

  async updateOrderStatus(
    orderId: string,
    newStatus: 'PROCESSING' | 'SHIPPED' | 'DELIVERED',
    academyUserId: string,
  ) {
    if (!Types.ObjectId.isValid(orderId)) {
      throw new AppError(StatusCodes.BAD_REQUEST, 'Invalid order ID');
    }

    const order = await ShopOrder.findById(orderId).populate('items.productId');
    if (!order) throw new AppError(StatusCodes.NOT_FOUND, 'Order not found');

    // Verify this academy owns at least one product in the order
    const acadProfile = await AcademyProfile.findOne({
      $or: [
        ...(Types.ObjectId.isValid(academyUserId)
          ? [
              { userId: new Types.ObjectId(academyUserId) },
              { _id: new Types.ObjectId(academyUserId) },
            ]
          : []),
        { userId: academyUserId },
      ],
    })
      .select('_id')
      .lean();

    const acadProductFilter: any = { $or: [] };
    if (Types.ObjectId.isValid(academyUserId))
      acadProductFilter.$or.push({ userId: new Types.ObjectId(academyUserId) });
    if (acadProfile) acadProductFilter.$or.push({ academyId: (acadProfile as any)._id });

    const academyProducts = acadProductFilter.$or.length
      ? await ShopProduct.find(acadProductFilter).select('_id').lean()
      : [];

    const productIds = new Set(academyProducts.map((p) => p._id.toString()));
    const ownsProduct = order.items.some((item: any) => {
      const pid = item.productId?._id?.toString() || item.productId?.toString();
      return pid && productIds.has(pid);
    });

    if (!ownsProduct) {
      throw new AppError(StatusCodes.FORBIDDEN, 'You can only update orders for your own products');
    }

    if (order.paymentStatus !== 'PAID') {
      throw new AppError(StatusCodes.BAD_REQUEST, 'Cannot update status of an unpaid order');
    }

    order.orderStatus = newStatus;
    await order.save();

    // Notify buyer about status change
    const buyerUserId = (order.userId as any)?._id?.toString() || order.userId?.toString();
    if (buyerUserId) {
      const statusMessages: Record<string, string> = {
        SHIPPED: `Your order #${order.orderNumber} has been shipped and is on its way! 🚚`,
        DELIVERED: `Your order #${order.orderNumber} has been delivered. Enjoy your purchase! 📦`,
        PROCESSING: `Your order #${order.orderNumber} is now being processed.`,
      };
      await notificationService
        .createNotification({
          recipientId: buyerUserId,
          recipientRole: 'PARENT',
          title: `Order ${newStatus.charAt(0) + newStatus.slice(1).toLowerCase()}`,
          message:
            statusMessages[newStatus] ||
            `Your order #${order.orderNumber} status updated to ${newStatus}.`,
          type: 'ORDER_STATUS',
          data: { orderId: order._id, orderNumber: order.orderNumber, orderStatus: newStatus },
        })
        .catch(() => {});
    }

    return order;
  }
}

export const shopOrderService = new ShopOrderService();
