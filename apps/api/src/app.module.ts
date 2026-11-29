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
import { CatalogService } from './catalog/catalog.service';
import { CatalogController } from './catalog/catalog.controller';

@Module({
  providers: [
    DatabaseService,
    TaxiGateway,
    AuthService,
    FinanceService,
    OrdersService,
    CargoService,
    CatalogService,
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
    CatalogController,
  ],
})
export class AppModule {}
