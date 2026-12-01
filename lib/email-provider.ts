type EmailRecipient = string | string[]

interface TransactionalEmail {
  to: EmailRecipient
  subject: string
  html: string
  text?: string
}

export async function sendTransactionalEmail(message: TransactionalEmail): Promise<void> {
  const apiKey = process.env.BREVO_API_KEY
  const fromEmail = process.env.BREVO_FROM_EMAIL

  if (!apiKey) throw new Error('BREVO_API_KEY is not configured')
  if (!fromEmail) throw new Error('BREVO_FROM_EMAIL is not configured')

  const fromName = process.env.BREVO_FROM_NAME ?? 'SIMS Notifications'
  const recipients = Array.isArray(message.to) ? message.to : [message.to]
  const response = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      sender: { name: fromName, email: fromEmail },
      to: recipients.map((email) => ({ email })),
      subject: message.subject,
      htmlContent: message.html,
      ...(message.text ? { textContent: message.text } : {}),
    }),
  })

  if (!response.ok) {
    const result = await response.json().catch(() => null) as { message?: string; code?: string } | null
    const reason = [result?.code, result?.message].filter(Boolean).join(': ') || `HTTP ${response.status}`
    throw new Error(`Brevo email delivery failed: ${reason}`)
  }
}