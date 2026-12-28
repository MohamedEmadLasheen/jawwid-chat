import { Body, Controller, Delete, Get, Header, HttpCode, Inject, Ip, Optional, Param, Post, Query, UseFilters } from '@nestjs/common';
import { Public } from '../../platform/auth/auth.guard';
import { CommErrorFilter } from '../../communication/api/http-exception.filter';
import { CLIENT_ADDRESS_POLICY, readClientAddressPolicy, sourceAddress, type ClientAddressPolicy } from '../../platform/auth/client-address';
import { TeacherApplicationPublicService } from './teacher-application-public.service';

/**
 * PD-92: the public application endpoints. No sign-in. Everything is metered, bound to a form token, and answers the
 * applicant their own data only. Nothing here reads another applicant, a staff member or the teacher account.
 */
@Controller('apply')
@UseFilters(CommErrorFilter)
export class TeacherApplicationPublicController {
  private readonly addressPolicy: ClientAddressPolicy;
  constructor(
    private readonly service: TeacherApplicationPublicService,
    @Optional() @Inject(CLIENT_ADDRESS_POLICY) addressPolicy?: ClientAddressPolicy,
  ) {
    this.addressPolicy = addressPolicy ?? readClientAddressPolicy();
  }

  @Public()
  @Get('form')
  @Header('Cache-Control', 'no-store')
  form() {
    return this.service.form();
  }

  @Public()
  @Post('uploads')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  mintUpload(@Body() body: Record<string, unknown>, @Ip() ip?: string) {
    return this.service.mintUpload(body ?? {}, sourceAddress(ip, this.addressPolicy));
  }

  @Public()
  @Post('uploads/:id/complete')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  complete(@Param('id') id: string, @Body() body: Record<string, unknown>) {
    return this.service.completeUpload(id, body ?? {});
  }

  @Public()
  @Delete('uploads/:id')
  @HttpCode(200)
  remove(@Param('id') id: string, @Query('formToken') formToken: string) {
    return this.service.removeUpload(id, formToken);
  }

  @Public()
  @Post()
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  submit(@Body() body: Record<string, unknown>, @Ip() ip?: string) {
    return this.service.submit(body ?? {}, sourceAddress(ip, this.addressPolicy));
  }

  @Public()
  @Get('status/:token')
  @Header('Cache-Control', 'no-store')
  @Header('X-Robots-Tag', 'noindex, nofollow')
  status(@Param('token') token: string) {
    return this.service.status(token);
  }
}
