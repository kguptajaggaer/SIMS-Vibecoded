import { NextRequest, NextResponse } from 'next/server'
import bcrypt from 'bcryptjs'
import { createClient } from '@supabase/supabase-js'

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => null)
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : ''
    const password = typeof body?.password === 'string' ? body.password : ''

    if (!email || !password) {
      return NextResponse.json({ error: 'Email and password are required.' }, { status: 400 })
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const supabaseKey = process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!supabaseUrl || !supabaseKey) {
      return NextResponse.json({ error: 'Supplier sign-in is not configured on the server.' }, { status: 503 })
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseKey)
    const { data: user, error } = await supabaseAdmin
      .from('users')
      .select('id, email, name, user_type, supplier_id, is_active, password_hash, created_at, updated_at')
      .eq('email', email)
      .eq('user_type', 'supplier')
      .maybeSingle()

    if (error) {
      console.error('Supplier sign-in database error:', error.message)
      return NextResponse.json({ error: 'Unable to sign in right now. Please try again later.' }, { status: 503 })
    }

    if (!user || !user.is_active || !user.password_hash) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 })
    }

    const isBcryptHash = /^\$2[aby]\$/.test(user.password_hash)
    const passwordValid = isBcryptHash
      ? await bcrypt.compare(password, user.password_hash)
      : password === user.password_hash

    if (!passwordValid) {
      return NextResponse.json({ error: 'Invalid email or password.' }, { status: 401 })
    }

    return NextResponse.json({
      user: {
        id: user.id,
        email: user.email,
        name: user.name ?? user.email,
        user_type: 'supplier',
        supplier_id: user.supplier_id ?? undefined,
        is_active: user.is_active,
        created_at: user.created_at ?? '',
        updated_at: user.updated_at ?? '',
      },
    })
  } catch (error) {
    console.error('Supplier sign-in error:', error instanceof Error ? error.message : 'Unknown error')
    return NextResponse.json({ error: 'Unable to sign in right now. Please try again later.' }, { status: 500 })
  }
}
