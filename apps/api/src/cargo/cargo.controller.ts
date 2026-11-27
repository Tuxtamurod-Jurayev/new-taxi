import { Body, Controller, Get, Inject, Param, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, JwtPayload, Roles, RolesGuard } from '../common/auth.guard';
import { CargoService } from './cargo.service';

@Controller('api/cargo')
@UseGuards(AuthGuard, RolesGuard)
export class CargoController {
  constructor(@Inject(CargoService) private readonly cargoService: CargoService) {}

  @Get('vehicles')
  getVehicles() {
    return this.cargoService.getVehicles();
  }

  @Get('types')
  getTypes() {
    return this.cargoService.getTypes();
  }

  @Roles('customer')
  @Post()
  create(@Req() req: { user: JwtPayload }, @Body() body: any) {
    return this.cargoService.createCargoOrder(req.user.sub, body);
  }

  @Roles('driver')
  @Get('available')
  getAvailable(@Req() req: { user: JwtPayload }) {
    return this.cargoService.getAvailableCargo(req.user.sub);
  }

  @Get('my')
  getMy(@Req() req: { user: JwtPayload }) {
    const role = req.user.activeRole === 'driver' ? 'driver' : 'customer';
    return this.cargoService.getMyCargo(req.user.sub, role);
  }

  @Roles('driver')
  @Post(':id/accept')
  accept(@Param('id') id: string, @Req() req: { user: JwtPayload }) {
    return this.cargoService.acceptCargo(id, req.user.sub);
  }

  @Post(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Req() req: { user: JwtPayload },
    @Body() body: { status: string; otp?: string },
  ) {
    return this.cargoService.updateCargoStatus(id, req.user.sub, body.status, body.otp);
  }
}
