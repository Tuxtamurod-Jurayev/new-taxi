import { Body, Controller, ForbiddenException, Get, Inject, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, JwtPayload, UserRole } from '../common/auth.guard';
import { AuthService } from './auth.service';

@Controller('api/auth')
export class AuthController {
  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  @Post('request-otp')
  requestOtp(@Body() body: { phone: string }) {
    return this.authService.requestOtp(body.phone);
  }

  @Post('verify-otp')
  verifyOtp(
    @Body()
    body: {
      phone: string;
      code: string;
      firstName?: string;
      lastName?: string;
      preferredRole?: UserRole;
    },
  ) {
    return this.authService.verifyOtp(body);
  }

  @Post('login-password')
  loginPassword(@Body() body: { phone: string; password: string }) {
    return this.authService.loginWithPassword(body.phone, body.password);
  }

  @Post('driver-login')
  driverLogin(@Body() body: { username: string; password: string; deviceId?: string }) {
    return this.authService.driverLogin(body);
  }

  @Post('driver-refresh')
  driverRefresh(@Body() body: { refreshToken: string; deviceId?: string }) {
    return this.authService.driverRefresh(body);
  }

  @UseGuards(AuthGuard)
  @Post('driver-logout')
  driverLogout(@Req() req: { user: JwtPayload }, @Body() body: { refreshToken?: string }) {
    return this.authService.driverLogout(req.user.sub, body?.refreshToken);
  }

  @Get('admin-contact')
  getAdminContact() {
    return this.authService.getAdminContact();
  }

  @Post('admin-login')
  adminLogin(@Body() body: { username: string; password: string }) {
    return this.authService.adminLogin(body);
  }

  @UseGuards(AuthGuard)
  @Post('admin-change-password')
  adminChangePassword(
    @Req() req: { user: JwtPayload },
    @Body() body: { currentPassword: string; newPassword: string },
  ) {
    return this.authService.adminChangePassword(req.user.sub, body);
  }

  @UseGuards(AuthGuard)
  @Post('register-driver')
  registerDriver() {
    throw new ForbiddenException(
      "Yangi haydovchini qo'shish va linyaga chiqarish faqat administrator tomonidan amalga oshiriladi",
    );
  }

  @UseGuards(AuthGuard)
  @Post('switch-role')
  switchRole(@Req() req: { user: JwtPayload }, @Body() body: { role: UserRole }) {
    return this.authService.switchRole(req.user.sub, body.role);
  }

  @UseGuards(AuthGuard)
  @Get('me')
  getMe(@Req() req: { user: JwtPayload }) {
    return this.authService.getMe(req.user.sub, req.user.activeRole);
  }
}
