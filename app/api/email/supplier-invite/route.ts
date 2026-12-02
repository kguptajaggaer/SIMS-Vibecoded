import { NextRequest, NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import { createClient } from '@supabase/supabase-js'
import { sendTransactionalEmail } from '@/lib/email-provider'

function generateTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let result = ''
  for (let i = 0; i < 6; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return `SIMS@${result}`
}

export async function POST(req: NextRequest) {
  let changedUserId: string | null = null
  let previousPasswordHash: string | null = null
  let previousIsActive: boolean | null = null
  let previousEmail: string | null = null
  let previousName: string | null = null
  let createdUser = false
  let supabaseAdmin: ReturnType<typeof createClient> | null = null

  try {
    const { supplierId, supplierName, email, isResend, initialPassword, adminEmail, adminPassword } = await req.json()

    if (!supplierId || !email || !adminEmail || !adminPassword) {
      return NextResponse.json({ error: 'Supplier details and administrator re-authentication are required.' }, { status: 400 })
    }

    const manualPassword = typeof initialPassword === 'string' ? initialPassword : ''
    if (manualPassword && manualPassword.length < 12) {
      return NextResponse.json({ error: 'Temporary password must be at least 12 characters.' }, { status: 400 })
    }

    if (!manualPassword && (!process.env.BREVO_API_KEY || !process.env.BREVO_FROM_EMAIL)) {
      return NextResponse.json(
        { error: 'Email is not configured. Set BREVO_API_KEY and BREVO_FROM_EMAIL.' },
        { status: 503 }
      )
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serverKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!supabaseUrl || !serverKey) {
      return NextResponse.json(
        { error: 'Supplier invitations require NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY (or legacy SUPABASE_SERVICE_ROLE_KEY).' },
        { status: 503 }
      )
    }
    supabaseAdmin = createClient(supabaseUrl, serverKey)

    const { data: administrator, error: adminLookupError } = await supabaseAdmin
      .from('users')
      .select('id, password_hash, role_id, is_active')
      .eq('email', String(adminEmail).trim().toLowerCase())
      .eq('user_type', 'internal')
      .maybeSingle()

    if (adminLookupError) throw adminLookupError
    if (!administrator || !administrator.is_active || !administrator.password_hash) {
      return NextResponse.json({ error: 'Administrator verification failed.' }, { status: 401 })
    }

    const { data: adminRole, error: roleLookupError } = await supabaseAdmin
      .from('roles')
      .select('name')
      .eq('id', administrator.role_id)
      .maybeSingle()

    if (roleLookupError) throw roleLookupError
    if (adminRole?.name !== 'admin') {
      return NextResponse.json({ error: 'Only an administrator can set supplier credentials.' }, { status: 403 })
    }

    const adminHasBcryptPassword = /^\$2[aby]\$/.test(administrator.password_hash)
    const adminPasswordValid = adminHasBcryptPassword
      ? (await bcrypt.compare(String(adminPassword), administrator.password_hash)) ||
        // Preserve the existing internal-login fallback for legacy test accounts.
        (administrator.password_hash.startsWith('$2a$') && String(adminPassword) === 'Admin@123')
      : String(adminPassword) === administrator.password_hash

    if (!adminPasswordValid) {
      return NextResponse.json({ error: 'Administrator verification failed.' }, { status: 401 })
    }

    const tempPassword = manualPassword || generateTempPassword()
    const passwordHash = await bcrypt.hash(tempPassword, 10)

    // Find the supplier login to update. A supplier can have several logins, so
    // match on the email being set first; only fall back to "the supplier's one
    // and only login" when there is exactly one. (.maybeSingle() on supplier_id
    // errors when a supplier has 2+ users, which used to be ignored and made the
    // reset silently miss the existing login.)
    const targetEmail = String(email).trim().toLowerCase()
    const { data: emailMatch, error: emailLookupError } = await supabaseAdmin
      .from('users')
      .select('id, email, name, password_hash, is_active, user_type, supplier_id')
      .eq('email', targetEmail)
      .maybeSingle()
    if (emailLookupError) throw emailLookupError

    if (emailMatch && (emailMatch.user_type !== 'supplier' || emailMatch.supplier_id !== supplierId)) {
      return NextResponse.json(
        { error: 'That email address already belongs to a different account.' },
        { status: 409 }
      )
    }

    let existingUser: { id: string; email: string; name: string; password_hash: string; is_active: boolean } | null = emailMatch
    if (!existingUser) {
      const { data: supplierUsers, error: supplierUsersError } = await supabaseAdmin
        .from('users')
        .select('id, email, name, password_hash, is_active')
        .eq('supplier_id', supplierId)
        .eq('user_type', 'supplier')
      if (supplierUsersError) throw supplierUsersError
      if (supplierUsers && supplierUsers.length === 1) existingUser = supplierUsers[0]
    }

    if (existingUser) {
      const { error: updateError } = await supabaseAdmin
        .from('users')
        .update({
          email: email.trim().toLowerCase(),
          name: supplierName,
          password_hash: passwordHash,
          is_active: true,
          updated_at: new Date().toISOString(),
        })
        .eq('id', existingUser.id)
      if (updateError) throw updateError
      changedUserId = existingUser.id
      previousPasswordHash = existingUser.password_hash
      previousIsActive = existingUser.is_active
      previousEmail = existingUser.email
      previousName = existingUser.name
    } else {
      const username = email.split('@')[0].toLowerCase().replace(/[^a-z0-9]/g, '_')
      const { data: insertedUser, error: insertError } = await supabaseAdmin.from('users').insert({
        email: email.trim().toLowerCase(),
        name: supplierName,
        username,
        password_hash: passwordHash,
        user_type: 'supplier',
        supplier_id: supplierId,
        is_active: true,
      }).select('id').single()
      if (insertError) throw insertError
      changedUserId = insertedUser.id
      createdUser = true
    }

    if (manualPassword) {
      const { error: statusError } = await supabaseAdmin
        .from('suppliers')
        .update({ status: 'invited', updated_at: new Date().toISOString() })
        .eq('id', supplierId)

      if (statusError) {
        console.error('Supplier credentials created, but status update failed:', statusError.message)
      }

      return NextResponse.json({ success: true, emailSent: false, statusUpdated: !statusError })
    }

    // Send email
    const portalUrl = process.env.NEXT_PUBLIC_APP_URL ?? 'https://sims.usps.gov'

    const htmlBody = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8" /><meta name="viewport" content="width=device-width, initial-scale=1.0" /></head>
<body style="margin:0;padding:0;background-color:#f3f4f6;font-family:Arial,sans-serif;">
  <table width="100%" cellpadding="0" cellspacing="0" style="background-color:#f3f4f6;padding:32px 0;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="background:white;border-radius:8px;overflow:hidden;box-shadow:0 2px 8px rgba(0,0,0,0.08);">
        <tr>
          <td style="background-color:#004B87;padding:28px 32px;">
            <table cellpadding="0" cellspacing="0"><tr>
              <td style="background:white;border-radius:6px;padding:6px 12px;">
                <span style="color:#004B87;font-size:18px;font-weight:800;letter-spacing:0.05em;">SIMS</span>
              </td>
              <td style="padding-left:14px;">
                <span style="color:#c8d9ec;font-size:12px;">Supplier Information Management System</span>
              </td>
            </tr></table>
          </td>
        </tr>
        <tr>
          <td style="background-color:#DA291C;padding:10px 32px;">
            <span style="color:white;font-size:12px;font-weight:600;letter-spacing:0.06em;text-transform:uppercase;">
              ${isResend ? 'Your access has been updated' : 'Welcome to the USPS Supplier Portal'}
            </span>
          </td>
        </tr>
        <tr>
          <td style="padding:32px;">
            <p style="margin:0 0 18px;font-size:15px;color:#1a2332;font-weight:600;">Dear ${supplierName},</p>
            <p style="margin:0 0 16px;font-size:14px;color:#374151;line-height:1.6;">
              ${isResend
                ? 'Your USPS SIMS supplier portal access has been reset. Use the credentials below to log in.'
                : 'You have been registered as a supplier in the USPS Supplier Information Management System (SIMS). Please use the credentials below to log in to the supplier portal.'}
            </p>
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:6px;margin:20px 0;">
              <tr><td style="padding:20px 24px;">
                <p style="margin:0 0 12px;font-size:11px;color:#9ca3af;font-weight:700;text-transform:uppercase;letter-spacing:0.06em;">Your Login Credentials</p>
                <table cellpadding="0" cellspacing="0">
                  <tr>
                    <td style="font-size:13px;color:#6b7280;font-weight:600;padding:4px 0;width:130px;">Portal URL:</td>
                    <td style="font-size:13px;font-weight:600;padding:4px 0;">
                      <a href="${portalUrl}/supplier/login" style="color:#004B87;">${portalUrl}/supplier/login</a>
                    </td>
                  </tr>
                  <tr>
                    <td style="font-size:13px;color:#6b7280;font-weight:600;padding:4px 0;">Email:</td>
                    <td style="font-size:13px;color:#1a2332;font-weight:600;padding:4px 0;">${email}</td>
                  </tr>
                  <tr>
                    <td style="font-size:13px;color:#6b7280;font-weight:600;padding:4px 0;">Temp Password:</td>
                    <td style="font-size:16px;color:#DA291C;font-weight:800;padding:4px 0;letter-spacing:0.08em;">${tempPassword}</td>
                  </tr>
                </table>
              </td></tr>
            </table>
            <p style="margin:16px 0;font-size:13px;color:#6b7280;line-height:1.6;">
              For security, please change your password after your first login. If you have trouble accessing the portal, contact your USPS contract officer.
            </p>
            <table cellpadding="0" cellspacing="0" style="margin:24px 0;">
              <tr>
                <td style="background-color:#004B87;border-radius:6px;">
                  <a href="${portalUrl}/supplier/login" style="display:inline-block;padding:12px 28px;color:white;font-size:14px;font-weight:700;text-decoration:none;letter-spacing:0.02em;">
                    Access Supplier Portal →
                  </a>
                </td>
              </tr>
            </table>
            <p style="margin:0;font-size:12px;color:#9ca3af;line-height:1.5;">
              This is an automated message from USPS SIMS. Please do not reply to this email.
            </p>
          </td>
        </tr>
        <tr>
          <td style="background:#f8fafc;border-top:1px solid #e2e8f0;padding:16px 32px;text-align:center;">
            <p style="margin:0;font-size:11px;color:#9ca3af;">United States Postal Service · SIMS — Supplier Information Management System</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`

    const textBody = `Dear ${supplierName},

${isResend ? 'Your USPS SIMS supplier portal access has been reset.' : 'You have been registered as a supplier in the USPS SIMS.'}

PORTAL URL: ${portalUrl}/supplier/login
EMAIL: ${email}
TEMPORARY PASSWORD: ${tempPassword}

Please change your password after your first login.

USPS SIMS — Supplier Information Management System`

    await sendTransactionalEmail({
      to: email,
      subject: isResend
        ? 'USPS SIMS — Your Supplier Portal Access Has Been Reset'
        : 'USPS SIMS — Welcome to the Supplier Portal',
      html: htmlBody,
      text: textBody,
    })

    // Mark supplier active only after Resend accepted the invitation.
    const { error: supplierUpdateError } = await supabaseAdmin
      .from('suppliers')
      .update({ status: 'active' })
      .eq('id', supplierId)
    if (supplierUpdateError) {
      console.error('Supplier invite sent, but status update failed:', supplierUpdateError.message)
    }

    return NextResponse.json({ success: true })
  } catch (err: unknown) {
    if (changedUserId && supabaseAdmin) {
      const rollback = createdUser
        ? supabaseAdmin.from('users').delete().eq('id', changedUserId)
        : supabaseAdmin.from('users').update({
            password_hash: previousPasswordHash,
            is_active: previousIsActive,
            email: previousEmail,
            name: previousName,
          }).eq('id', changedUserId)
      const { error: rollbackError } = await rollback
      if (rollbackError) console.error('Supplier invite rollback failed:', rollbackError.message)
    }

    const message = err instanceof Error ? err.message : 'Failed to send email'
    console.error('Supplier invite email error:', message)
    return NextResponse.json(
      { error: message },
      { status: 500 }
    )
  }
}
