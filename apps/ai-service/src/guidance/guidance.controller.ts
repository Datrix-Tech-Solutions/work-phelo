import {
  BadRequestException,
  Controller,
  Get,
  Req,
  ServiceUnavailableException,
} from '@nestjs/common';
import type { Request } from 'express';
import { buildGuidancePublication, IN_APP_GUIDANCE_RELEASE } from './guidance-catalog';

@Controller()
export class GuidanceController {
  @Get('guidance')
  guidance(@Req() request: Request) {
    if (
      request.originalUrl !== '/api/guidance' ||
      request.headers['transfer-encoding'] !== undefined ||
      ![undefined, '0'].includes(request.headers['content-length']) ||
      request.headers['idempotency-key'] !== undefined
    )
      throw new BadRequestException('Invalid guidance request');

    const publication = buildGuidancePublication(IN_APP_GUIDANCE_RELEASE, Date.now());
    if (!publication) throw new ServiceUnavailableException('Product guidance is unavailable');
    return publication;
  }
}
