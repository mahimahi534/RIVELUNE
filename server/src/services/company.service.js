import { createHash, randomBytes } from 'node:crypto'
import { resolveTxt } from 'node:dns/promises'
import { ApiError } from '../utils/ApiError.js'
import { hashPassword } from '../utils/passwordHash.js'

const editableFields = {
  companyName: 'company_name',
  storeName: 'store_name',
  subdomain: 'subdomain',
  logoUrl: 'logo_url',
  faviconUrl: 'favicon_url',
  stampUrl: 'stamp_url',
  tagline: 'tagline',
  primaryColor: 'primary_color',
  secondaryColor: 'secondary_color',
  theme: 'theme',
  description: 'description',
  contactEmail: 'contact_email',
  contactPhone: 'contact_phone',
  address: 'address',
  city: 'city',
  country: 'country',
  currency: 'currency',
  timezone: 'timezone',
}

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function safeDatabaseInteger(value, field) {
  let integer
  if (typeof value === 'number' && Number.isSafeInteger(value)) {
    integer = BigInt(value)
  } else if (typeof value === 'bigint') {
    integer = value
  } else if (typeof value === 'string' && /^-?\d+$/.test(value)) {
    integer = BigInt(value)
  } else {
    integer = null
  }
  if (
    integer === null ||
    integer < 0n ||
    integer > BigInt(Number.MAX_SAFE_INTEGER)
  ) {
    throw new ApiError(
      500,
      'NUMERIC_PRECISION_LIMIT',
      `The ${field} value exceeds the supported numeric range.`,
    )
  }
  return Number(integer)
}

function mapCompany(row) {
  const company = {
    id: String(row.id),
    companyName: row.company_name,
    storeName: row.store_name,
    subdomain: row.subdomain,
    customDomain: row.custom_domain,
    customDomainVerified: row.custom_domain_verified_at != null,
    logoUrl: row.logo_url,
    faviconUrl: row.favicon_url,
    stampUrl: row.stamp_url,
    tagline: row.tagline,
    primaryColor: row.primary_color,
    secondaryColor: row.secondary_color,
    theme: row.theme,
    description: row.description,
    contactEmail: row.contact_email,
    contactPhone: row.contact_phone,
    address: row.address,
    city: row.city,
    country: row.country,
    currency: row.currency,
    timezone: row.timezone,
    setupComplete: row.setup_completed_at != null,
    setupCompletedAt: row.setup_completed_at,
    isActive: typeof row.is_active === 'boolean'
      ? row.is_active
      : Boolean(Number(row.is_active)),
  }
  if (Object.hasOwn(row, 'owner_email')) {
    company.ownerEmail = row.owner_email
    company.ownerName = row.owner_name
    company.planKey = row.plan_key
    company.subscriptionStatus = row.subscription_status
    company.trialEndsAt = row.trial_ends_at
    company.currentPeriodEnd = row.current_period_end
  }
  return company
}

const companySelect = `SELECT id, company_name, store_name, subdomain, custom_domain,
  custom_domain_verified_at, logo_url, favicon_url, stamp_url, tagline, primary_color,
  secondary_color, theme, description, contact_email, contact_phone, address,
  city, country, currency, timezone, setup_completed_at, is_active
  FROM companies`

async function createInvitation(connection, { companyId, email, fullName, role, createdBy }) {
  const [existing] = await connection.query(
    'SELECT id FROM admin_users WHERE email = $1 LIMIT 1',
    [email],
  )
  if (existing[0]) {
    throw new ApiError(409, 'ADMIN_EMAIL_ALREADY_REGISTERED', 'That email already has an administrator account.')
  }
  const token = randomBytes(32).toString('base64url')
  await connection.query(
    `INSERT INTO admin_invitations
       (company_id, email, full_name, role, token_hash, created_by_admin_id, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP + INTERVAL '7 days')`,
    [companyId, email, fullName, role, hashToken(token), createdBy],
  )
  return token
}

export function createCompanyService(pool, { resolveTxtImpl = resolveTxt } = {}) {
  function requirePool() {
    if (!pool) {
      throw new ApiError(503, 'DATABASE_UNAVAILABLE', 'Company settings are temporarily unavailable.')
    }
    return pool
  }

  return {
    async getPublicCompany(companyId) {
      const database = requirePool()
      const [rows] = await database.query(
        `${companySelect} WHERE id = $1 AND is_active = TRUE LIMIT 1`,
        [companyId],
      )
      if (!rows[0]) throw new ApiError(404, 'STORE_NOT_FOUND', 'This store could not be found.')
      const company = mapCompany(rows[0])
      return {
        storeName: company.storeName,
        subdomain: company.subdomain,
        logoUrl: company.logoUrl,
        faviconUrl: company.faviconUrl,
        stampUrl: company.stampUrl,
        tagline: company.tagline,
        primaryColor: company.primaryColor,
        secondaryColor: company.secondaryColor,
        theme: company.theme,
        description: company.description,
        contactEmail: company.contactEmail,
        contactPhone: company.contactPhone,
        country: company.country,
        currency: company.currency,
        timezone: company.timezone,
      }
    },

    async getCompany(companyId) {
      const database = requirePool()
      const [rows] = await database.query(
        `${companySelect} WHERE id = $1 LIMIT 1`,
        [companyId],
      )
      if (!rows[0]) throw new ApiError(404, 'STORE_NOT_FOUND', 'This store could not be found.')
      return mapCompany(rows[0])
    },

    async listCompanies() {
      const database = requirePool()
      const [rows] = await database.query(
        `SELECT companies.id, companies.company_name, companies.store_name, companies.subdomain,
          companies.custom_domain, companies.custom_domain_verified_at, companies.logo_url,
          companies.favicon_url, companies.stamp_url, companies.tagline, companies.primary_color, companies.secondary_color,
          companies.theme, companies.description, companies.contact_email, companies.contact_phone,
          companies.address, companies.city, companies.country, companies.currency, companies.timezone,
          companies.setup_completed_at, companies.is_active,
          (SELECT email FROM admin_users WHERE company_id = companies.id AND role = 'owner'
            ORDER BY id ASC LIMIT 1) AS owner_email,
          (SELECT full_name FROM admin_users WHERE company_id = companies.id AND role = 'owner'
            ORDER BY id ASC LIMIT 1) AS owner_name,
          subscriptions.plan_key,
          subscriptions.status AS subscription_status,
          subscriptions.trial_ends_at,
          subscriptions.current_period_end
         FROM companies
         LEFT JOIN company_subscriptions subscriptions ON subscriptions.company_id = companies.id
         ORDER BY companies.created_at DESC, companies.id DESC`,
      )
      return rows.map(mapCompany)
    },

    async updatePlatformCompany(companyId, updates, admin) {
      const database = requirePool()
      const connection = await database.getConnection()
      try {
        await connection.beginTransaction()
        if (Object.hasOwn(updates, 'isActive')) {
          await connection.query(
            'UPDATE companies SET is_active = $1 WHERE id = $2',
            [updates.isActive, companyId],
          )
        }
        if (updates.planKey || updates.subscriptionStatus) {
          if (updates.planKey) {
            const [plans] = await connection.query(
              'SELECT plan_key FROM subscription_plans WHERE plan_key = $1 AND is_active = TRUE LIMIT 1',
              [updates.planKey],
            )
            if (!plans[0]) {
              throw new ApiError(400, 'SUBSCRIPTION_PLAN_INVALID', 'Select an available subscription plan.')
            }
          }
          const [currentRows] = await connection.query(
            'SELECT plan_key, status FROM company_subscriptions WHERE company_id = $1 FOR UPDATE',
            [companyId],
          )
          if (!currentRows[0]) {
            throw new ApiError(404, 'SUBSCRIPTION_NOT_FOUND', 'This store has no subscription record.')
          }
          const planKey = updates.planKey ?? currentRows[0].plan_key
          const status = updates.subscriptionStatus ?? currentRows[0].status
          await connection.query(
            `UPDATE company_subscriptions
             SET plan_key = $1, status = $2,
                 current_period_start = CASE WHEN $3 = 'active' AND current_period_start IS NULL
                   THEN CURRENT_TIMESTAMP ELSE current_period_start END
             WHERE company_id = $4`,
            [planKey, status, status, companyId],
          )
        }
        await connection.query(
          `INSERT INTO admin_audit_logs
             (admin_user_id, company_id, action, entity_type, entity_id, details)
           VALUES ($1, $2, 'platform.company.updated', 'company', $3, $4)`,
          [
            admin.id,
            companyId,
            companyId,
            JSON.stringify(updates),
          ],
        )
        await connection.commit()
        return this.getCompany(companyId)
      } catch (error) {
        await connection.rollback()
        if (error?.code === '23503') {
          throw new ApiError(400, 'SUBSCRIPTION_PLAN_INVALID', 'Select an available subscription plan.')
        }
        throw error
      } finally {
        connection.release()
      }
    },

    async registerCompany(input) {
      const database = requirePool()
      const connection = await database.getConnection()
      try {
        await connection.beginTransaction()
        const [companyResult] = await connection.query(
          `INSERT INTO companies
             (company_name, store_name, subdomain, contact_email, country, currency, timezone)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id`,
          [
            input.companyName,
            input.storeName,
            input.subdomain,
            input.ownerEmail,
            input.country,
            input.currency,
            input.timezone,
          ],
        )
        const companyId = String(companyResult.insertId)
        const passwordHash = await hashPassword(input.password)
        const [adminResult] = await connection.query(
          `INSERT INTO admin_users
             (company_id, email, password_hash, full_name, role, is_active)
           VALUES ($1, $2, $3, $4, 'owner', TRUE)
           RETURNING id`,
          [companyId, input.ownerEmail, passwordHash, input.ownerName],
        )
        await connection.query(
          'INSERT INTO shipping_settings (company_id, currency) VALUES ($1, $2)',
          [companyId, input.currency],
        )
        await connection.query(
          'INSERT INTO payment_settings (company_id) VALUES ($1)',
          [companyId],
        )
        await connection.query(
          `INSERT INTO company_subscriptions (company_id, plan_key, status, trial_ends_at)
           VALUES ($1, 'starter', 'trialing', CURRENT_TIMESTAMP + INTERVAL '14 days')`,
          [companyId],
        )
        await connection.query(
          `INSERT INTO admin_audit_logs
             (admin_user_id, company_id, action, entity_type, entity_id, details)
           VALUES ($1, $2, 'company.registered', 'company', $3, '{}'::jsonb)`,
          [adminResult.insertId, companyId, companyId],
        )
        await connection.commit()
        return {
          company: await this.getCompany(companyId),
          owner: {
            id: String(adminResult.insertId),
            email: input.ownerEmail,
            fullName: input.ownerName,
            role: 'owner',
          },
        }
      } catch (error) {
        await connection.rollback()
        if (error?.code === '23505') {
          throw new ApiError(
            409,
            'REGISTRATION_UNAVAILABLE',
            'That store URL or email address is already registered.',
          )
        }
        throw error
      } finally {
        connection.release()
      }
    },

    async createCompany(input, platformAdmin) {
      const database = requirePool()
      const connection = await database.getConnection()
      try {
        await connection.beginTransaction()
        const [result] = await connection.query(
          `INSERT INTO companies
             (company_name, store_name, subdomain, contact_email, country, currency, timezone)
           VALUES ($1, $2, $3, $4, $5, $6, $7)
           RETURNING id`,
          [
            input.companyName,
            input.storeName,
            input.subdomain,
            input.ownerEmail,
            input.country,
            input.currency,
            input.timezone,
          ],
        )
        const companyId = String(result.insertId)
        await connection.query(
          'INSERT INTO shipping_settings (company_id, currency) VALUES ($1, $2)',
          [companyId, input.currency],
        )
        await connection.query(
          'INSERT INTO payment_settings (company_id) VALUES ($1)',
          [companyId],
        )
        await connection.query(
          `INSERT INTO company_subscriptions (company_id, plan_key, status, trial_ends_at)
           VALUES ($1, 'starter', 'trialing', CURRENT_TIMESTAMP + INTERVAL '14 days')`,
          [companyId],
        )
        const token = await createInvitation(connection, {
          companyId,
          email: input.ownerEmail,
          fullName: input.ownerName,
          role: 'owner',
          createdBy: platformAdmin.id,
        })
        await connection.query(
          `INSERT INTO admin_audit_logs
             (admin_user_id, company_id, action, entity_type, entity_id, details)
           VALUES ($1, $2, 'company.created', 'company', $3, $4)`,
          [
            platformAdmin.id,
            companyId,
            companyId,
            JSON.stringify({ subdomain: input.subdomain }),
          ],
        )
        await connection.commit()
        return {
          company: await this.getCompany(companyId),
          invitationToken: token,
        }
      } catch (error) {
        await connection.rollback()
        if (error?.code === '23505') {
          throw new ApiError(409, 'STORE_NAME_UNAVAILABLE', 'That store URL or administrator email is already in use.')
        }
        throw error
      } finally {
        connection.release()
      }
    },

    async updateCompany(companyId, updates, admin) {
      const database = requirePool()
      const entries = Object.entries(updates)
        .filter(([field]) => Object.hasOwn(editableFields, field))
      if (entries.length === 0) {
        throw new ApiError(400, 'EMPTY_COMPANY_UPDATE', 'Provide at least one company setting to update.')
      }
      if (Object.hasOwn(updates, 'currency')) {
        const [businessRows] = await database.query(
          'SELECT (SELECT COUNT(*) FROM products WHERE company_id = $1) AS products, (SELECT COUNT(*) FROM orders WHERE company_id = $2) AS orders',
          [companyId, companyId],
        )
        if (safeDatabaseInteger(businessRows[0]?.products ?? 0, 'product count') > 0 ||
          safeDatabaseInteger(businessRows[0]?.orders ?? 0, 'order count') > 0) {
          throw new ApiError(
            409,
            'STORE_CURRENCY_LOCKED',
            'Currency cannot be changed after products or orders have been added.',
          )
        }
      }
      const assignments = entries
        .map(([field], index) => `${editableFields[field]} = $${index + 1}`)
        .join(', ')
      try {
        await database.query(
          `UPDATE companies SET ${assignments} WHERE id = $${entries.length + 1}`,
          [...entries.map(([, value]) => value), companyId],
        )
      } catch (error) {
        if (error?.code === '23505') {
          throw new ApiError(409, 'STORE_NAME_UNAVAILABLE', 'That store URL is already in use.')
        }
        throw error
      }
      await database.query(
        `INSERT INTO admin_audit_logs
           (admin_user_id, company_id, action, entity_type, entity_id, details)
         VALUES ($1, $2, 'company.settings.updated', 'company', $3, $4)`,
        [
          admin.id,
          companyId,
          companyId,
          JSON.stringify({ fields: entries.map(([field]) => field) }),
        ],
      )
      if (Object.hasOwn(updates, 'currency')) {
        await database.query(
          'UPDATE shipping_settings SET currency = $1 WHERE company_id = $2',
          [updates.currency, companyId],
        )
      }
      return this.getCompany(companyId)
    },

    async listCompanyAdmins(companyId) {
      const database = requirePool()
      const [rows] = await database.query(
        `SELECT id, email, full_name, role, is_active, created_at
         FROM admin_users WHERE company_id = $1 ORDER BY role, full_name, id`,
        [companyId],
      )
      return rows.map((row) => ({
        id: String(row.id),
        email: row.email,
        fullName: row.full_name,
        role: row.role,
        isActive: typeof row.is_active === 'boolean'
          ? row.is_active
          : Boolean(Number(row.is_active)),
        createdAt: row.created_at,
      }))
    },

    async updateCompanyAdmin(companyId, targetAdminId, updates, actor) {
      if (String(actor.id) === String(targetAdminId) && updates.isActive === false) {
        throw new ApiError(400, 'CANNOT_DISABLE_SELF', 'You cannot deactivate your own administrator account.')
      }
      const database = requirePool()
      const connection = await database.getConnection()
      try {
        await connection.beginTransaction()
        const [rows] = await connection.query(
          `SELECT id, role FROM admin_users
           WHERE id = $1 AND company_id = $2 LIMIT 1 FOR UPDATE`,
          [targetAdminId, companyId],
        )
        const target = rows[0]
        if (!target || target.role === 'owner') {
          throw new ApiError(404, 'ADMIN_NOT_FOUND', 'This store administrator could not be found.')
        }
        const setClauses = []
        const values = []
        if (updates.role) {
          setClauses.push(`role = $${values.length + 1}`)
          values.push(updates.role)
        }
        if (Object.hasOwn(updates, 'isActive')) {
          setClauses.push(`is_active = $${values.length + 1}`)
          values.push(updates.isActive)
        }
        await connection.query(
          `UPDATE admin_users SET ${setClauses.join(', ')} WHERE id = $${values.length + 1} AND company_id = $${values.length + 2}`,
          [...values, targetAdminId, companyId],
        )
        await connection.query(
          `INSERT INTO admin_audit_logs
             (admin_user_id, company_id, action, entity_type, entity_id, details)
           VALUES ($1, $2, 'company.admin.updated', 'admin_user', $3, $4)`,
          [
            actor.id,
            companyId,
            targetAdminId,
            JSON.stringify(updates),
          ],
        )
        await connection.commit()
        return (await this.listCompanyAdmins(companyId))
          .find((admin) => admin.id === String(targetAdminId))
      } catch (error) {
        await connection.rollback()
        throw error
      } finally {
        connection.release()
      }
    },

    async markSetupComplete(companyId, admin) {
      const database = requirePool()
      const company = await this.getCompany(companyId)
      if (!company.companyName || !company.storeName || !company.contactEmail) {
        throw new ApiError(
          400,
          'COMPANY_SETUP_INCOMPLETE',
          'Add a business name, store name, and contact email before completing setup.',
        )
      }
      await database.query(
        'UPDATE companies SET setup_completed_at = CURRENT_TIMESTAMP WHERE id = $1',
        [companyId],
      )
      await database.query(
        `INSERT INTO admin_audit_logs
           (admin_user_id, company_id, action, entity_type, entity_id, details)
         VALUES ($1, $2, 'company.setup.completed', 'company', $3, '{}'::jsonb)`,
        [admin.id, companyId, companyId],
      )
      return this.getCompany(companyId)
    },

    async requestCustomDomain(companyId, customDomain, admin) {
      const database = requirePool()
      const token = randomBytes(24).toString('hex')
      await database.query(
        `UPDATE companies
         SET custom_domain = $1, custom_domain_token_hash = $2,
             custom_domain_requested_at = CURRENT_TIMESTAMP,
             custom_domain_verified_at = NULL
         WHERE id = $3`,
        [customDomain, hashToken(token), companyId],
      )
      await database.query(
        `INSERT INTO admin_audit_logs
           (admin_user_id, company_id, action, entity_type, entity_id, details)
         VALUES ($1, $2, 'company.domain.requested', 'company', $3, $4)`,
        [admin.id, companyId, companyId, JSON.stringify({ customDomain })],
      )
      return {
        domain: customDomain,
        recordType: 'TXT',
        recordName: customDomain,
        recordValue: `rivelune-verification=${token}`,
        verified: false,
      }
    },

    async verifyCustomDomain(companyId, admin) {
      const database = requirePool()
      const [rows] = await database.query(
        `SELECT custom_domain, custom_domain_token_hash
         FROM companies WHERE id = $1 LIMIT 1`,
        [companyId],
      )
      const company = rows[0]
      if (!company?.custom_domain || !company.custom_domain_token_hash) {
        throw new ApiError(409, 'CUSTOM_DOMAIN_NOT_REQUESTED', 'Request a custom domain before verifying it.')
      }
      let records
      try {
        records = await resolveTxtImpl(company.custom_domain)
      } catch (error) {
        if (['ENODATA', 'ENOTFOUND', 'ESERVFAIL', 'ETIMEOUT'].includes(error?.code)) {
          throw new ApiError(409, 'DOMAIN_VERIFICATION_PENDING', 'The verification TXT record was not found yet.')
        }
        throw error
      }
      const expected = company.custom_domain_token_hash
      const recordFound = records.flat().some((record) => {
        if (!record.startsWith('rivelune-verification=')) return false
        return hashToken(record.slice('rivelune-verification='.length)) === expected
      })
      if (!recordFound) {
        throw new ApiError(409, 'DOMAIN_VERIFICATION_PENDING', 'The verification TXT record does not match.')
      }
      await database.query(
        `UPDATE companies SET custom_domain_verified_at = CURRENT_TIMESTAMP
         WHERE id = $1`,
        [companyId],
      )
      await database.query(
        `INSERT INTO admin_audit_logs
           (admin_user_id, company_id, action, entity_type, entity_id, details)
         VALUES ($1, $2, 'company.domain.verified', 'company', $3, '{}'::jsonb)`,
        [admin.id, companyId, companyId],
      )
      return { domain: company.custom_domain, verified: true }
    },

    async inviteAdmin(companyId, input, admin) {
      const database = requirePool()
      const connection = await database.getConnection()
      try {
        await connection.beginTransaction()
        const token = await createInvitation(connection, {
          companyId,
          email: input.email,
          fullName: input.fullName,
          role: input.role,
          createdBy: admin.id,
        })
        await connection.query(
          `INSERT INTO admin_audit_logs
             (admin_user_id, company_id, action, entity_type, entity_id, details)
           VALUES ($1, $2, 'admin.invitation.created', 'company', $3, $4)`,
          [admin.id, companyId, companyId, JSON.stringify({ email: input.email, role: input.role })],
        )
        await connection.commit()
        return { email: input.email, invitationToken: token }
      } catch (error) {
        await connection.rollback()
        throw error
      } finally {
        connection.release()
      }
    },

    async acceptInvitation({ token, password }) {
      const database = requirePool()
      const connection = await database.getConnection()
      try {
        await connection.beginTransaction()
        const [rows] = await connection.query(
          `SELECT id, company_id, email, full_name, role
           FROM admin_invitations
           WHERE token_hash = $1 AND accepted_at IS NULL
             AND expires_at > CURRENT_TIMESTAMP
           LIMIT 1 FOR UPDATE`,
          [hashToken(token)],
        )
        const invitation = rows[0]
        if (!invitation) {
          throw new ApiError(400, 'INVITATION_INVALID', 'This administrator invitation is invalid or expired.')
        }
        const passwordHash = await hashPassword(password)
        const [result] = await connection.query(
          `INSERT INTO admin_users
             (company_id, email, password_hash, full_name, role, is_active)
           VALUES ($1, $2, $3, $4, $5, TRUE)
           RETURNING id`,
          [
            invitation.company_id,
            invitation.email,
            passwordHash,
            invitation.full_name,
            invitation.role,
          ],
        )
        await connection.query(
          'UPDATE admin_invitations SET accepted_at = CURRENT_TIMESTAMP WHERE id = $1',
          [invitation.id],
        )
        await connection.query(
          `INSERT INTO admin_audit_logs
             (admin_user_id, company_id, action, entity_type, entity_id, details)
           VALUES ($1, $2, 'admin.invitation.accepted', 'admin_user', $3, '{}'::jsonb)`,
          [result.insertId, invitation.company_id, String(result.insertId)],
        )
        await connection.commit()
        return { email: invitation.email, accepted: true }
      } catch (error) {
        await connection.rollback()
        if (error?.code === '23505') {
          throw new ApiError(409, 'ADMIN_EMAIL_ALREADY_REGISTERED', 'This email already has an administrator account.')
        }
        throw error
      } finally {
        connection.release()
      }
    },
  }
}
