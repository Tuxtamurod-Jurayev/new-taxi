import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import * as jwt from 'jsonwebtoken';
import { JWT_SECRET, JwtPayload } from '../common/auth.guard';

@WebSocketGateway({
  cors: {
    origin: '*',
  },
})
export class TaxiGateway implements OnGatewayConnection, OnGatewayDisconnect {
  @WebSocketServer()
  server!: Server;

  handleConnection(client: Socket) {
    try {
      const token =
        (client.handshake.auth?.token as string) ||
        (client.handshake.headers?.authorization?.replace('Bearer ', '') as string);
      if (!token) {
        client.disconnect();
        return;
      }
      const payload = jwt.verify(token, JWT_SECRET) as JwtPayload;
      client.data.user = payload;
      client.join(`user:${payload.sub}`);
      client.join(`role:${payload.activeRole}`);
    } catch {
      client.disconnect();
    }
  }

  handleDisconnect(_client: Socket) {
    // Cleanup handled automatically by Socket.IO rooms
  }

  @SubscribeMessage('join:order')
  handleJoinOrder(@ConnectedSocket() client: Socket, @MessageBody() orderId: string) {
    if (orderId) {
      client.join(`order:${orderId}`);
    }
  }

  emitNewOrderToDrivers(order: any) {
    this.server.to('role:driver').to('role:admin').emit('order:new', order);
  }

  emitOrderOfferToDriver(driverUserId: string, order: any) {
    this.server.to(`user:${driverUserId}`).to('role:admin').emit('order:new', order);
  }

  emitOrderOfferExpired(driverUserId: string, orderId: string) {
    this.server.to(`user:${driverUserId}`).emit('order:offer_expired', { orderId });
  }

  emitOrderClosedToDrivers(orderId: string, acceptedDriverId: string) {
    this.server
      .to('role:driver')
      .emit('order:closed', { orderId, acceptedDriverId });
  }

  emitOrderUpdated(order: any) {
    this.server
      .to(`order:${order.id}`)
      .to(`user:${order.customer_user_id}`)
      .to('role:admin')
      .emit('order:updated', order);

    if (order.driver_user_id) {
      this.server.to(`user:${order.driver_user_id}`).emit('order:updated', order);
    }
  }

  emitDriverLocation(payload: {
    driverId: string;
    lat: number;
    lng: number;
    heading?: number;
    orderId?: string | null;
    customerUserId?: string | null;
  }) {
    this.server.to('role:admin').emit('driver:location', payload);
    if (payload.orderId) {
      this.server.to(`order:${payload.orderId}`).emit('driver:location', payload);
    } else {
      // Free online driver: broadcast position to customers watching nearby taxis
      this.server.to('role:customer').emit('driver:nearby_move', payload);
    }
    if (payload.customerUserId) {
      this.server
        .to(`user:${payload.customerUserId}`)
        .emit('driver:location', payload);
    }
  }

  emitTripMeter(payload: {
    orderId: string;
    tripId: string;
    distanceKm: number;
    currentPrice: number;
    durationSeconds: number;
    customerUserId?: string;
    driverUserId?: string;
  }) {
    this.server.to(`order:${payload.orderId}`).emit('trip:meter', payload);
    if (payload.customerUserId) {
      this.server.to(`user:${payload.customerUserId}`).emit('trip:meter', payload);
    }
    if (payload.driverUserId) {
      this.server.to(`user:${payload.driverUserId}`).emit('trip:meter', payload);
    }
  }

  emitChatMessage(
    orderId: string,
    msg: any,
    customerUserId?: string,
    driverUserId?: string,
  ) {
    this.server.to(`order:${orderId}`).emit('chat:message', msg);
    if (customerUserId) {
      this.server.to(`user:${customerUserId}`).emit('chat:message', msg);
    }
    if (driverUserId) {
      this.server.to(`user:${driverUserId}`).emit('chat:message', msg);
    }
  }

  emitCallIncoming(orderId: string, payload: any) {
    this.server.to(`order:${orderId}`).emit('call:incoming', payload);
  }

  emitCustomerNotification(userId: string, payload: any) {
    this.server.to(`user:${userId}`).emit('customer:notification', payload);
  }

  emitWalletUpdated(userId: string, summary: any) {
    this.server.to(`user:${userId}`).emit('wallet:updated', summary);
  }

  emitCargoNew(cargo: any) {
    this.server.to('role:driver').to('role:admin').emit('cargo:new', cargo);
  }

  emitCargoClosed(cargoId: string, acceptedDriverId: string) {
    this.server.to('role:driver').emit('cargo:closed', { cargoId, acceptedDriverId });
  }

  emitCargoUpdated(cargo: any) {
    this.server
      .to(`user:${cargo.customer_user_id}`)
      .to('role:admin')
      .emit('cargo:updated', cargo);
    if (cargo.driver_user_id) {
      this.server.to(`user:${cargo.driver_user_id}`).emit('cargo:updated', cargo);
    }
  }
}
