import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import * as jwt from 'jsonwebtoken';
import { DatabaseService } from '../database/database.service';

export type UserRole = 'customer' | 'driver' | 'admin';

export interface JwtPayload {
  sub: string;
  phone: string;
  activeRole: UserRole;
  roles: UserRole[];
}

export const JWT_SECRET = process.env.JWT_SECRET || 'yagona-taxi-dev-secret-2026';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    @Optional() @Inject(DatabaseService) private readonly database?: DatabaseService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest();
    const authHeader = req.headers?.authorization as string | undefined;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Token taqdim etilmadi');
    }
    const token = authHeader.slice(7);
    try {
      const payload = jwt.verify(token, JWT_SECRET) as JwtPayload;
      if (this.database?.db) {
        const userRow = this.database.db
          .prepare(`SELECT is_blocked FROM users WHERE id = ?`)
          .get(payload.sub) as { is_blocked: number } | undefined;
        if (!userRow) {
          throw new UnauthorizedException('Foydalanuvchi topilmadi');
        }
        if (userRow.is_blocked) {
          throw new ForbiddenException('Hisobingiz administrator tomonidan bloklangan');
        }
      }
      req.user = payload;
      return true;
    } catch (err) {
      if (err instanceof ForbiddenException || err instanceof UnauthorizedException) {
        throw err;
      }
      throw new UnauthorizedException('Yaroqsiz yoki muddati tugagan token');
    }
  }
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(@Inject(Reflector) private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<UserRole[]>(ROLES_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }
    const req = context.switchToHttp().getRequest();
    const user = req.user as JwtPayload | undefined;
    if (!user) {
      throw new UnauthorizedException();
    }
    if (!requiredRoles.includes(user.activeRole)) {
      throw new ForbiddenException(
        `Ushbu amal faqat [${requiredRoles.join(', ')}] roli uchun ruxsat etilgan`,
      );
    }
    return true;
  }
}
