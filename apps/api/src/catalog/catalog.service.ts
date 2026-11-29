import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService, uid } from '../database/database.service';

@Injectable()
export class CatalogService {
  constructor(@Inject(DatabaseService) private readonly database: DatabaseService) {}

  private logAction(adminId: string, action: string, targetType: string, targetId: string, details?: any) {
    this.database.db
      .prepare(
        `INSERT INTO admin_logs (id, admin_id, action, target_type, target_id, details)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .run(uid('alog'), adminId, action, targetType, targetId, details ? JSON.stringify(details) : null);
  }

  getBrands(includeArchived = false) {
    return this.database.db
      .prepare(
        includeArchived
          ? `SELECT * FROM vehicle_brands ORDER BY CASE WHEN id = 'brand_chevrolet' THEN 0 ELSE 1 END, name ASC`
          : `SELECT * FROM vehicle_brands WHERE is_active = 1 AND is_archived = 0 ORDER BY CASE WHEN id = 'brand_chevrolet' THEN 0 ELSE 1 END, name ASC`,
      )
      .all();
  }

  createBrand(adminId: string, body: { name: string; logoUrl?: string; country?: string }) {
    if (!body?.name?.trim()) throw new BadRequestException('Brend nomi kiritilishi shart');
    const id = uid('brand');
    this.database.db
      .prepare(
        `INSERT INTO vehicle_brands (id, name, logo_url, country, is_active, is_archived)
         VALUES (?, ?, ?, ?, 1, 0)`,
      )
      .run(id, body.name.trim(), body.logoUrl || null, body.country || null);
    this.logAction(adminId, 'create_brand', 'vehicle_brand', id, body);
    return this.database.db.prepare(`SELECT * FROM vehicle_brands WHERE id = ?`).get(id);
  }

  updateBrand(
    adminId: string,
    id: string,
    body: { name?: string; logoUrl?: string; country?: string; is_active?: boolean; is_archived?: boolean },
  ) {
    const cur = this.database.db.prepare(`SELECT * FROM vehicle_brands WHERE id = ?`).get(id) as any;
    if (!cur) throw new NotFoundException('Brend topilmadi');
    this.database.db
      .prepare(
        `UPDATE vehicle_brands SET name = ?, logo_url = ?, country = ?, is_active = ?, is_archived = ? WHERE id = ?`,
      )
      .run(
        body.name?.trim() || cur.name,
        body.logoUrl !== undefined ? body.logoUrl : cur.logo_url,
        body.country !== undefined ? body.country : cur.country,
        body.is_active !== undefined ? (body.is_active ? 1 : 0) : cur.is_active,
        body.is_archived !== undefined ? (body.is_archived ? 1 : 0) : cur.is_archived,
        id,
      );
    this.logAction(adminId, 'update_brand', 'vehicle_brand', id, body);
    return this.database.db.prepare(`SELECT * FROM vehicle_brands WHERE id = ?`).get(id);
  }

  getModelsByBrand(brandId: string, includeArchived = false) {
    const models = this.database.db
      .prepare(
        includeArchived
          ? `SELECT * FROM vehicle_models WHERE brand_id = ? ORDER BY market_status ASC, name ASC`
          : `SELECT * FROM vehicle_models WHERE brand_id = ? AND is_active = 1 AND is_archived = 0 ORDER BY market_status ASC, name ASC`,
      )
      .all(brandId) as any[];

    return models.map((m) => ({
      ...m,
      trims: this.database.db
        .prepare(`SELECT * FROM vehicle_trims WHERE model_id = ? AND is_active = 1 ORDER BY name ASC`)
        .all(m.id),
    }));
  }

  createModel(
    adminId: string,
    body: {
      brandId: string;
      name: string;
      vehicleCategory: string;
      marketStatus?: 'official' | 'used_market' | 'discontinued';
      productionStartYear?: number;
      productionEndYear?: number | null;
      imageUrl?: string;
      trims?: string[];
    },
  ) {
    if (!body.brandId || !body.name?.trim()) {
      throw new BadRequestException('Brend va model nomi kiritilishi shart');
    }
    const id = uid('mod');
    this.database.db
      .prepare(
        `INSERT INTO vehicle_models (id, brand_id, name, vehicle_category, market_status, production_start_year, production_end_year, image_url, is_active, is_archived)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 0)`,
      )
      .run(
        id,
        body.brandId,
        body.name.trim(),
        body.vehicleCategory || 'Sedan',
        body.marketStatus || 'official',
        Number(body.productionStartYear || 2020),
        body.productionEndYear ?? null,
        body.imageUrl || null,
      );
    if (body.trims?.length) {
      const ins = this.database.db.prepare(
        `INSERT OR IGNORE INTO vehicle_trims (id, model_id, name) VALUES (?, ?, ?)`,
      );
      for (const tr of body.trims) {
        if (tr.trim()) ins.run(uid('trim'), id, tr.trim());
      }
    }
    this.logAction(adminId, 'create_model', 'vehicle_model', id, body);
    return this.database.db.prepare(`SELECT * FROM vehicle_models WHERE id = ?`).get(id);
  }

  updateModel(
    adminId: string,
    id: string,
    body: {
      name?: string;
      vehicleCategory?: string;
      marketStatus?: string;
      productionStartYear?: number;
      productionEndYear?: number | null;
      imageUrl?: string;
      is_active?: boolean;
      is_archived?: boolean;
    },
  ) {
    const cur = this.database.db.prepare(`SELECT * FROM vehicle_models WHERE id = ?`).get(id) as any;
    if (!cur) throw new NotFoundException('Model topilmadi');
    this.database.db
      .prepare(
        `UPDATE vehicle_models
         SET name = ?, vehicle_category = ?, market_status = ?, production_start_year = ?, production_end_year = ?, image_url = ?, is_active = ?, is_archived = ?
         WHERE id = ?`,
      )
      .run(
        body.name?.trim() || cur.name,
        body.vehicleCategory || cur.vehicle_category,
        body.marketStatus || cur.market_status,
        body.productionStartYear ?? cur.production_start_year,
        body.productionEndYear !== undefined ? body.productionEndYear : cur.production_end_year,
        body.imageUrl !== undefined ? body.imageUrl : cur.image_url,
        body.is_active !== undefined ? (body.is_active ? 1 : 0) : cur.is_active,
        body.is_archived !== undefined ? (body.is_archived ? 1 : 0) : cur.is_archived,
        id,
      );
    this.logAction(adminId, 'update_model', 'vehicle_model', id, body);
    return this.database.db.prepare(`SELECT * FROM vehicle_models WHERE id = ?`).get(id);
  }

  addTrim(adminId: string, modelId: string, name: string) {
    if (!name?.trim()) throw new BadRequestException('Komplektatsiya nomi shart');
    const id = uid('trim');
    this.database.db
      .prepare(`INSERT INTO vehicle_trims (id, model_id, name, is_active) VALUES (?, ?, ?, 1)`)
      .run(id, modelId, name.trim());
    this.logAction(adminId, 'add_trim', 'vehicle_trim', id, { modelId, name });
    return this.database.db.prepare(`SELECT * FROM vehicle_trims WHERE id = ?`).get(id);
  }

  getColors(includeInactive = false) {
    return this.database.db
      .prepare(
        includeInactive
          ? `SELECT * FROM vehicle_colors ORDER BY name_uz ASC`
          : `SELECT * FROM vehicle_colors WHERE is_active = 1 ORDER BY name_uz ASC`,
      )
      .all();
  }

  createColor(adminId: string, body: { name_uz: string; color_hex: string }) {
    if (!body?.name_uz?.trim() || !body?.color_hex?.trim()) {
      throw new BadRequestException('Rang nomi va HEX kodi shart');
    }
    const id = uid('col');
    this.database.db
      .prepare(`INSERT INTO vehicle_colors (id, name_uz, color_hex, is_active) VALUES (?, ?, ?, 1)`)
      .run(id, body.name_uz.trim(), body.color_hex.trim());
    this.logAction(adminId, 'create_color', 'vehicle_color', id, body);
    return this.database.db.prepare(`SELECT * FROM vehicle_colors WHERE id = ?`).get(id);
  }

  updateColor(
    adminId: string,
    id: string,
    body: { name_uz?: string; color_hex?: string; is_active?: boolean },
  ) {
    const cur = this.database.db.prepare(`SELECT * FROM vehicle_colors WHERE id = ?`).get(id) as any;
    if (!cur) throw new NotFoundException('Rang topilmadi');
    this.database.db
      .prepare(`UPDATE vehicle_colors SET name_uz = ?, color_hex = ?, is_active = ? WHERE id = ?`)
      .run(
        body.name_uz?.trim() || cur.name_uz,
        body.color_hex?.trim() || cur.color_hex,
        body.is_active !== undefined ? (body.is_active ? 1 : 0) : cur.is_active,
        id,
      );
    this.logAction(adminId, 'update_color', 'vehicle_color', id, body);
    return this.database.db.prepare(`SELECT * FROM vehicle_colors WHERE id = ?`).get(id);
  }

  getApkReleases() {
    return this.database.db
      .prepare(`SELECT * FROM apk_releases ORDER BY created_at DESC`)
      .all();
  }

  createApkRelease(
    adminId: string,
    body: {
      appType: 'customer' | 'driver';
      packageName: string;
      versionName: string;
      versionCode: number;
      downloadUrl: string;
      releaseNotes?: string;
    },
  ) {
    const id = uid('apk');
    this.database.db
      .prepare(
        `INSERT INTO apk_releases (id, app_type, package_name, version_name, version_code, download_url, release_notes, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
      )
      .run(
        id,
        body.appType,
        body.packageName,
        body.versionName,
        Number(body.versionCode || 1),
        body.downloadUrl,
        body.releaseNotes || '',
      );
    this.logAction(adminId, 'create_apk_release', 'apk_release', id, body);
    return this.database.db.prepare(`SELECT * FROM apk_releases WHERE id = ?`).get(id);
  }

  getBranding() {
    return (
      this.database.db
        .prepare(`SELECT * FROM branding_settings WHERE id = 'default'`)
        .get() || {
        id: 'default',
        primary_logo_url: '/favicon.svg',
        customer_logo_url: '/favicon.svg',
        driver_logo_url: '/favicon.svg',
        admin_logo_url: '/favicon.svg',
        favicon_url: '/favicon.svg',
      }
    );
  }

  updateBranding(
    adminId: string,
    body: {
      primary_logo_url?: string;
      customer_logo_url?: string;
      driver_logo_url?: string;
      admin_logo_url?: string;
      favicon_url?: string;
    },
  ) {
    const validateLogo = (val?: string) => {
      if (!val) return undefined;
      if (val.length > 300_000) {
        throw new BadRequestException('Logo fayli hajmi 300 KB dan oshmasligi kerak');
      }
      if (
        !val.startsWith('/') &&
        !val.startsWith('https://') &&
        !val.startsWith('http://') &&
        !val.startsWith('data:image/')
      ) {
        throw new BadRequestException('Noto‘g‘ri logo URL yoki rasm formati');
      }
      return val;
    };

    const cur = this.getBranding() as any;
    this.database.db
      .prepare(
        `UPDATE branding_settings
         SET primary_logo_url = ?, customer_logo_url = ?, driver_logo_url = ?, admin_logo_url = ?, favicon_url = ?, updated_at = datetime('now')
         WHERE id = 'default'`,
      )
      .run(
        validateLogo(body.primary_logo_url) ?? cur.primary_logo_url,
        validateLogo(body.customer_logo_url) ?? cur.customer_logo_url,
        validateLogo(body.driver_logo_url) ?? cur.driver_logo_url,
        validateLogo(body.admin_logo_url) ?? cur.admin_logo_url,
        validateLogo(body.favicon_url) ?? cur.favicon_url,
      );
    this.logAction(adminId, 'update_branding', 'branding_settings', 'default', {
      updatedFields: Object.keys(body),
    });
    return this.getBranding();
  }
}
