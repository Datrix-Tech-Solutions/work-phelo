import {
  Controller,
  Get,
  Header,
  NotFoundException,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import * as jwt from 'jsonwebtoken';
import type { RequestUser } from '@work-phelo/types';
import {
  OWN_LEAVE_HR_PATH,
  OWN_LEAVE_OPERATION,
  OWN_LEAVE_PERMISSION,
  OWN_LEAVE_PROOF_SECONDS,
  ownLeavePrototypeEnabled,
  Permission,
} from '@work-phelo/config';
import { RequireFeature } from '../auth/decorators/feature.decorator';
import { RequireModule } from '../auth/decorators/module.decorator';
import { RequirePermissions } from '../auth/decorators/permissions.decorator';
import { FeatureGuard } from '../auth/guards/feature.guard';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { ModuleGuard } from '../auth/guards/module.guard';
import { PermissionsGuard } from '../auth/guards/permissions.guard';
import { OwnLeaveAssistanceService } from './own-leave-assistance.service';

@Controller('leave/assistance')
@UseGuards(JwtAuthGuard, ModuleGuard, FeatureGuard, PermissionsGuard)
@RequireModule('hr')
@RequireFeature('hr', 'leave')
export class OwnLeaveAssistanceController {
  constructor(private readonly assistance: OwnLeaveAssistanceService) {}

  @Get('own-annual-balance')
  @Header('Cache-Control', 'no-store, private')
  @RequirePermissions(Permission.READ_OWN_LEAVE)
  get(@Req() req: Request & { user: RequestUser }) {
    if (!ownLeavePrototypeEnabled(process.env)) throw new NotFoundException();
    const invalid = () =>
      new UnauthorizedException('Invalid leave balance authorization');
    if (
      req.method !== 'GET' ||
      req.originalUrl !== OWN_LEAVE_HR_PATH ||
      req.headers.cookie !== undefined ||
      req.headers['transfer-encoding'] !== undefined ||
      ![undefined, '0'].includes(req.headers['content-length']) ||
      !req.user.permissions?.includes(OWN_LEAVE_PERMISSION) ||
      req.user.tenantId !== process.env.OWN_LEAVE_PROTOTYPE_TENANT_ID
    )
      throw invalid();

    try {
      const raw = req.headers['x-gateway-auth-context'];
      if (typeof raw !== 'string') throw invalid();
      // JwtAuthGuard has verified token, subject, tenant and the permissions hash
      // against this same assertion. This check additionally binds the operation.
      const proof = jwt.verify(raw, process.env.JWT_SECRET!, {
        algorithms: ['HS256'],
        audience: 'hr',
        issuer: 'workphelo-gateway',
        maxAge: OWN_LEAVE_PROOF_SECONDS,
      });
      if (
        typeof proof === 'string' ||
        proof.operation !== OWN_LEAVE_OPERATION ||
        proof.method !== 'GET' ||
        proof.path !== OWN_LEAVE_HR_PATH ||
        typeof proof.iat !== 'number' ||
        typeof proof.exp !== 'number' ||
        proof.exp - proof.iat !== OWN_LEAVE_PROOF_SECONDS ||
        typeof proof.jti !== 'string' ||
        !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(proof.jti)
      )
        throw invalid();
      return this.assistance.read(req.user, proof.jti);
    } catch {
      throw invalid();
    }
  }
}
