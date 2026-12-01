import { NextRequest, NextResponse } from 'next/server'
import { sendTransactionalEmail } from '@/lib/email-provider'

export async function POST(req: NextRequest) {
  const { to } = await req.json().catch(() => ({ to: '' }))

  const apiKey = process.env.BREVO_API_KEY
  const fromEmail = process.env.BREVO_FROM_EMAIL
  const appUrl = process.env.NEXT_PUBLIC_APP_URL
  const testToken = process.env.EMAIL_TEST_TOKEN

  if (!testToken) {
    return NextResponse.json({ ok: false, error: 'EMAIL_TEST_TOKEN is not configured' }, { status: 503 })
  }
  if (req.headers.get('authorization') !== `Bearer ${testToken}`) {
    return NextResponse.json({ ok: false, error: 'Unauthorized' }, { status: 401 })
  }

  // Report configuration presence only; never return credential material.
  const envReport = {
    hasApiKey: !!apiKey,
    hasFromEmail: !!fromEmail,
    hasAppUrl: !!appUrl,
    toEmail: to || 'MISSING',
  }

  if (!apiKey) {
    return NextResponse.json({ ok: false, error: 'BREVO_API_KEY not set', env: envReport })
  }
  if (!fromEmail) {
    return NextResponse.json({ ok: false, error: 'BREVO_FROM_EMAIL not set', env: envReport })
  }
  if (!to) {
    return NextResponse.json({ ok: false, error: 'POST body must include { "to": "your@email.com" }', env: envReport })
  }

  try {
    await sendTransactionalEmail({
      to,
      subject: 'SIMS Email Test',
      text: 'If you see this, Brevo is working correctly.',
      html: '<p>If you see this, <strong>Brevo is working correctly</strong>.</p>',
    })
    return NextResponse.json({ ok: true, message: `Test email sent to ${to}`, env: envReport })
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : 'Failed to send test email'
    return NextResponse.json({ ok: false, error, env: envReport }, { status: 500 })
  }
}
