import { ApiError } from '../utils/ApiError.js'

function requirePool(pool) {
  if (!pool) {
    throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Shipping settings are temporarily unavailable.')
  }
  return pool
}

async function withTransaction(database, operation) {
  const connection = await database.getConnection()
  try {
    await connection.beginTransaction()
    const result = await operation(connection)
    await connection.commit()
    return result
  } catch (error) {
    await connection.rollback()
    throw error
  } finally {
    connection.release()
  }
}

async function writeAudit(database, admin, action, entityType, entityId, details) {
  await database.execute(
    `INSERT INTO admin_audit_logs
       (admin_user_id, company_id, action, entity_type, entity_id, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [admin.id, admin.companyId, action, entityType, String(entityId), JSON.stringify(details)],
  )
}

function duplicateConflict(error, message) {
  if (error?.code === '23505') {
    throw new ApiError(409, 'SHIPPING_CONFIGURATION_CONFLICT', message)
  }
  throw error
}

export function createAdminShippingService(pool) {
  return {
    async getConfiguration(companyId) {
      const database = requirePool(pool)
      const [settingsRows] = await database.execute(
        `SELECT currency, default_shipping_fee, free_shipping_threshold,
                cash_on_delivery_enabled, updated_at
         FROM shipping_settings
         WHERE company_id = $1`,
        [companyId],
      )
      const [zoneRows] = await database.execute(
        `SELECT id, code, name, description, is_active, created_at, updated_at
         FROM shipping_zones
         WHERE company_id = $1
         ORDER BY name ASC, id ASC`,
        [companyId],
      )
      const [rateRows] = await database.execute(
        `SELECT rate.id, rate.shipping_zone_id, zone.name AS zone_name,
                rate.city, rate.area, rate.shipping_fee,
                rate.free_shipping_threshold, rate.minimum_delivery_days,
                rate.maximum_delivery_days, rate.is_active
         FROM shipping_rates rate
         JOIN shipping_zones zone
           ON zone.id = rate.shipping_zone_id
          AND zone.company_id = rate.company_id
         WHERE rate.company_id = $1
         ORDER BY zone.name ASC, rate.city ASC, rate.area ASC, rate.id ASC`,
        [companyId],
      )
      const settings = settingsRows[0] ?? {
        currency: 'PKR',
        default_shipping_fee: '0.00',
        free_shipping_threshold: null,
        cash_on_delivery_enabled: 1,
        updated_at: null,
      }
      return {
        settings: {
          currency: settings.currency,
          defaultShippingFee: settings.default_shipping_fee,
          freeShippingThreshold: settings.free_shipping_threshold,
          cashOnDeliveryEnabled: Boolean(Number(settings.cash_on_delivery_enabled)),
          updatedAt: settings.updated_at,
        },
        zones: zoneRows.map((zone) => ({
          id: String(zone.id),
          code: zone.code,
          name: zone.name,
          description: zone.description,
          isActive: Boolean(Number(zone.is_active)),
          rates: rateRows
            .filter((rate) => String(rate.shipping_zone_id) === String(zone.id))
            .map((rate) => ({
              id: String(rate.id),
              shippingZoneId: String(rate.shipping_zone_id),
              zoneName: rate.zone_name,
              city: rate.city,
              area: rate.area,
              shippingFee: rate.shipping_fee,
              freeShippingThreshold: rate.free_shipping_threshold,
              minimumDeliveryDays: rate.minimum_delivery_days === null
                ? null
                : Number(rate.minimum_delivery_days),
              maximumDeliveryDays: rate.maximum_delivery_days === null
                ? null
                : Number(rate.maximum_delivery_days),
              isActive: Boolean(Number(rate.is_active)),
            })),
        })),
      }
    },

    async updateSettings(settings, admin) {
      const database = requirePool(pool)
      const [companyRows] = await database.execute(
        'SELECT currency FROM companies WHERE id = $1 LIMIT 1',
        [admin.companyId],
      )
      if (!companyRows[0]) throw new ApiError(404, 'STORE_NOT_FOUND', 'This store could not be found.')
      await withTransaction(database, async (connection) => {
        await connection.execute(
          `INSERT INTO shipping_settings
             (company_id, currency, default_shipping_fee, free_shipping_threshold,
              cash_on_delivery_enabled, updated_by_admin_id)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (company_id) DO UPDATE SET
           default_shipping_fee = EXCLUDED.default_shipping_fee,
           free_shipping_threshold = EXCLUDED.free_shipping_threshold,
           cash_on_delivery_enabled = EXCLUDED.cash_on_delivery_enabled,
           updated_by_admin_id = EXCLUDED.updated_by_admin_id`,
          [
            admin.companyId,
            companyRows[0].currency,
            settings.defaultShippingFee,
            settings.freeShippingThreshold,
            settings.cashOnDeliveryEnabled,
            admin.id,
          ],
        )
        await writeAudit(
          connection,
          admin,
          'shipping.settings.updated',
          'shipping_settings',
          admin.companyId,
          {
            defaultShippingFee: settings.defaultShippingFee,
            freeShippingThreshold: settings.freeShippingThreshold,
            cashOnDeliveryEnabled: settings.cashOnDeliveryEnabled,
          },
        )
      })
      return (await this.getConfiguration(admin.companyId)).settings
    },

    async createZone(zone, admin) {
      const database = requirePool(pool)
      try {
        const result = await withTransaction(database, async (connection) => {
          const [insertResult] = await connection.execute(
            `INSERT INTO shipping_zones (company_id, code, name, description, is_active)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id`,
            [admin.companyId, zone.code, zone.name, zone.description ?? null, zone.isActive],
          )
          await writeAudit(
            connection,
            admin,
            'shipping.zone.created',
            'shipping_zone',
            insertResult.insertId,
            { code: zone.code, isActive: zone.isActive },
          )
          return insertResult
        })
        return { id: String(result.insertId), ...zone }
      } catch (error) {
        duplicateConflict(error, 'A shipping zone with that code already exists.')
      }
    },

    async updateZone(id, updates, admin) {
      const database = requirePool(pool)
      const fields = {
        code: 'code',
        name: 'name',
        description: 'description',
        isActive: 'is_active',
      }
      const entries = Object.entries(updates)
      const assignments = entries
        .map(([key], index) => `${fields[key]} = $${index + 1}`)
        .join(', ')
      try {
        await withTransaction(database, async (connection) => {
          const [existingRows] = await connection.execute(
            'SELECT id FROM shipping_zones WHERE id = $1 AND company_id = $2 LIMIT 1 FOR UPDATE',
            [id, admin.companyId],
          )
          if (!existingRows[0]) {
            throw new ApiError(404, 'SHIPPING_ZONE_NOT_FOUND', 'Shipping zone was not found.')
          }
          await connection.execute(
            `UPDATE shipping_zones SET ${assignments} WHERE id = $${entries.length + 1} AND company_id = $${entries.length + 2}`,
            [...entries.map(([, value]) => value), id, admin.companyId],
          )
          await writeAudit(
            connection,
            admin,
            'shipping.zone.updated',
            'shipping_zone',
            id,
            { fields: entries.map(([key]) => key) },
          )
        })
        return { id: String(id), ...updates }
      } catch (error) {
        duplicateConflict(error, 'A shipping zone with that code already exists.')
      }
    },

    async createRate(rate, admin) {
      const database = requirePool(pool)
      try {
        const result = await withTransaction(database, async (connection) => {
          const [zones] = await connection.execute(
            'SELECT id FROM shipping_zones WHERE id = $1 AND company_id = $2 LIMIT 1 FOR UPDATE',
            [rate.shippingZoneId, admin.companyId],
          )
          if (!zones[0]) {
            throw new ApiError(404, 'SHIPPING_ZONE_NOT_FOUND', 'Shipping zone was not found.')
          }
          const [insertResult] = await connection.execute(
            `INSERT INTO shipping_rates
               (company_id, shipping_zone_id, city, area, shipping_fee, free_shipping_threshold,
                minimum_delivery_days, maximum_delivery_days, is_active)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
             RETURNING id`,
            [
              admin.companyId,
              rate.shippingZoneId,
              rate.city,
              rate.area,
              rate.shippingFee,
              rate.freeShippingThreshold,
              rate.minimumDeliveryDays,
              rate.maximumDeliveryDays,
              rate.isActive,
            ],
          )
          await writeAudit(
            connection,
            admin,
            'shipping.rate.created',
            'shipping_rate',
            insertResult.insertId,
            { zoneId: rate.shippingZoneId, city: rate.city, area: rate.area },
          )
          return insertResult
        })
        return { id: String(result.insertId), ...rate }
      } catch (error) {
        duplicateConflict(error, 'A rate already exists for that zone, city, and area.')
      }
    },

    async updateRate(id, updates, admin) {
      const database = requirePool(pool)
      const fields = {
        shippingZoneId: 'shipping_zone_id',
        city: 'city',
        area: 'area',
        shippingFee: 'shipping_fee',
        freeShippingThreshold: 'free_shipping_threshold',
        minimumDeliveryDays: 'minimum_delivery_days',
        maximumDeliveryDays: 'maximum_delivery_days',
        isActive: 'is_active',
      }
      const entries = Object.entries(updates)
      const assignments = entries
        .map(([key], index) => `${fields[key]} = $${index + 1}`)
        .join(', ')
      try {
        const next = await withTransaction(database, async (connection) => {
          const [existingRows] = await connection.execute(
            `SELECT shipping_zone_id AS shippingZoneId, city, area,
                    shipping_fee AS shippingFee,
                    free_shipping_threshold AS freeShippingThreshold,
                    minimum_delivery_days AS minimumDeliveryDays,
                    maximum_delivery_days AS maximumDeliveryDays,
                    is_active AS isActive
             FROM shipping_rates
             WHERE id = $1 AND company_id = $2
             LIMIT 1
             FOR UPDATE`,
            [id, admin.companyId],
          )
          const existing = existingRows[0]
          if (!existing) {
            throw new ApiError(404, 'SHIPPING_RATE_NOT_FOUND', 'Shipping rate was not found.')
          }
          const updatedRate = { ...existing, ...updates }
          if (
            updatedRate.minimumDeliveryDays !== null &&
            updatedRate.minimumDeliveryDays !== undefined &&
            updatedRate.maximumDeliveryDays !== null &&
            updatedRate.maximumDeliveryDays !== undefined &&
            Number(updatedRate.maximumDeliveryDays) < Number(updatedRate.minimumDeliveryDays)
          ) {
            throw new ApiError(
              400,
              'INVALID_DELIVERY_ESTIMATE',
              'Maximum delivery days cannot be less than minimum delivery days.',
            )
          }
          if (updates.shippingZoneId) {
            const [zones] = await connection.execute(
              'SELECT id FROM shipping_zones WHERE id = $1 AND company_id = $2 LIMIT 1 FOR UPDATE',
              [updates.shippingZoneId, admin.companyId],
            )
            if (!zones[0]) {
              throw new ApiError(404, 'SHIPPING_ZONE_NOT_FOUND', 'Shipping zone was not found.')
            }
          }
          await connection.execute(
            `UPDATE shipping_rates SET ${assignments} WHERE id = $${entries.length + 1} AND company_id = $${entries.length + 2}`,
            [...entries.map(([, value]) => value), id, admin.companyId],
          )
          await writeAudit(
            connection,
            admin,
            'shipping.rate.updated',
            'shipping_rate',
            id,
            { fields: entries.map(([key]) => key) },
          )
          return updatedRate
        })
        return { id: String(id), ...next }
      } catch (error) {
        duplicateConflict(error, 'A rate already exists for that zone, city, and area.')
      }
    },
  }
}
