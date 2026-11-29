import { Body, Controller, Get, Inject, Param, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, JwtPayload, Roles, RolesGuard } from '../common/auth.guard';
import { CatalogService } from './catalog.service';

@Controller('api/catalog')
export class CatalogController {
  constructor(@Inject(CatalogService) private readonly catalogService: CatalogService) {}

  @Get('brands')
  getBrands(@Query('includeArchived') includeArchived?: string) {
    return this.catalogService.getBrands(includeArchived === '1');
  }

  @Get('brands/:brandId/models')
  getModels(
    @Param('brandId') brandId: string,
    @Query('includeArchived') includeArchived?: string,
  ) {
    return this.catalogService.getModelsByBrand(brandId, includeArchived === '1');
  }

  @Get('colors')
  getColors(@Query('includeInactive') includeInactive?: string) {
    return this.catalogService.getColors(includeInactive === '1');
  }

  @Get('apk-releases')
  getApkReleases() {
    return this.catalogService.getApkReleases();
  }

  @Get('branding')
  getBranding() {
    return this.catalogService.getBranding();
  }

  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  @Put('admin/branding')
  updateBranding(@Req() req: { user: JwtPayload }, @Body() body: any) {
    return this.catalogService.updateBranding(req.user.sub, body);
  }

  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  @Post('admin/brands')
  createBrand(@Req() req: { user: JwtPayload }, @Body() body: any) {
    return this.catalogService.createBrand(req.user.sub, body);
  }

  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  @Put('admin/brands/:id')
  updateBrand(@Param('id') id: string, @Req() req: { user: JwtPayload }, @Body() body: any) {
    return this.catalogService.updateBrand(req.user.sub, id, body);
  }

  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  @Post('admin/models')
  createModel(@Req() req: { user: JwtPayload }, @Body() body: any) {
    return this.catalogService.createModel(req.user.sub, body);
  }

  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  @Put('admin/models/:id')
  updateModel(@Param('id') id: string, @Req() req: { user: JwtPayload }, @Body() body: any) {
    return this.catalogService.updateModel(req.user.sub, id, body);
  }

  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  @Post('admin/models/:modelId/trims')
  addTrim(
    @Param('modelId') modelId: string,
    @Req() req: { user: JwtPayload },
    @Body() body: { name: string },
  ) {
    return this.catalogService.addTrim(req.user.sub, modelId, body.name);
  }

  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  @Post('admin/colors')
  createColor(@Req() req: { user: JwtPayload }, @Body() body: any) {
    return this.catalogService.createColor(req.user.sub, body);
  }

  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  @Put('admin/colors/:id')
  updateColor(@Param('id') id: string, @Req() req: { user: JwtPayload }, @Body() body: any) {
    return this.catalogService.updateColor(req.user.sub, id, body);
  }

  @UseGuards(AuthGuard, RolesGuard)
  @Roles('admin')
  @Post('admin/apk-releases')
  createApkRelease(@Req() req: { user: JwtPayload }, @Body() body: any) {
    return this.catalogService.createApkRelease(req.user.sub, body);
  }
}
