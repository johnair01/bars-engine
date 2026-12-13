import { NextRequest, NextResponse } from 'next/server'
import { getCurrentPlayer } from '@/lib/auth'
import { parseAppearance } from '@/lib/character-appearance'

const courtyardOrigin = 'https://calrunia-character-courtyard-001.wendell729559.chatgpt.site'
const headers = { 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' }

export async function GET(request: NextRequest) {
  const player = await getCurrentPlayer()
  if (!player) {
    const login = new URL('/login', request.url)
    login.searchParams.set('returnTo', '/character/appearance')
    return NextResponse.redirect(login, { status: 303, headers })
  }
  const recipe = parseAppearance(player.appearance3d)
  if (!recipe?.identity) {
    return NextResponse.redirect(new URL('/character/appearance?courtyard=save-first', request.url), { status: 303, headers })
  }

  // The private Site consumes the fragment in the browser. No account credential crosses origins.
  const creator = new URL('/', courtyardOrigin)
  creator.hash = new URLSearchParams({ 'bars-appearance': JSON.stringify(recipe) }).toString()
  return NextResponse.redirect(creator, { status: 303, headers })
}
