import { Module } from '@nestjs/common';
import { DatabaseService } from './database/database.service';
import { TaxiGateway } from './realtime/taxi.gateway';
import { AuthService } from './auth/auth.service';
import { AuthController } from './auth/auth.controller';
import { OrdersService } from './orders/orders.service';
import { OrdersController } from './orders/orders.controller';
import { PublicOrdersController } from './orders/public-orders.controller';
import { DriverController } from './driver/driver.controller';
import { AdminController } from './admin/admin.controller';
import { CargoService } from './cargo/cargo.service';
import { CargoController } from './cargo/cargo.controller';
import { HealthController } from './health.controller';
import { FinanceService } from './finance/finance.service';
import { FinanceController } from './finance/finance.controller';

@Module({
  providers: [
    DatabaseService,
    TaxiGateway,
    AuthService,
    FinanceService,
    OrdersService,
    CargoService,
  ],
  controllers: [
    HealthController,
    AuthController,
    OrdersController,
    PublicOrdersController,
    DriverController,
    AdminController,
    CargoController,
    FinanceController,
  ],
})
export class AppModule {}
