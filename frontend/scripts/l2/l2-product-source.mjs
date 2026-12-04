import { writeFile } from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'

/**
 * 从本地后端动态解析 L2 任务：只输入商品 ID，资料/尺寸/图片全部实时取，
 * 参数留给大模型，不在 job 里写死 llmParams。
 */

const DEFAULT_BASE_URL = 'http://localhost:8082'

export function categoryOf(product) {
  const kind = String(product.kind || '').toLowerCase()
  const text = [
    ...(Array.isArray(product.categoryPath) ? product.categoryPath : [product.categoryPath]),
    product.kind, product.name, product.desc, product.variant,
  ].filter(Boolean).join(' ')
  if (/沙发|sofa/i.test(text)) return 'sofa'
  if (/前台|吧台|接待台/.test(text)) return 'counter'
  if (/茶几|边几/.test(text)) return 'coffee-table'
  if (/会议桌|洽谈桌|培训桌/.test(text)) return 'conference-table'
  if (kind === 'chair' || /椅|吧凳/.test(text)) return 'chair'
  if (kind === 'cabinet' || /柜类|柜|收纳|储物/.test(text)) return 'cabinet'
  // 会议桌/餐桌/茶几等不属于桌类 builder，交给后续 table family。
  if (/会议桌|餐桌|茶几|茶桌|掼蛋桌|牌桌|台灯|灯饰/.test(text)) return ''
  if (kind === 'desk' || kind.endsWith('-desk') || /桌|台|工位/i.test(text)) return 'desk'
  return ''
}

async function login(baseUrl, username, password) {
  const response = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  const body = await response.json().catch(() => null)
  if (!response.ok || body?.code !== 200) throw new Error(`本地登录失败：${body?.message || response.status}`)
  const cookies = response.headers.getSetCookie?.() || []
  const session = cookies.find(item => item.startsWith('RSDP_SESSION='))
  if (!session) throw new Error('本地登录未返回 RSDP_SESSION')
  return session.split(';')[0]
}

async function downloadImage(url, cookie) {
  if (!url) return ''
  try {
    const response = await fetch(url, { headers: cookie ? { Cookie: cookie } : {} })
    const type = response.headers.get('content-type') || ''
    if (!response.ok || !type.startsWith('image/')) return ''
    const ext = type.includes('png') ? '.png' : type.includes('webp') ? '.webp' : '.jpg'
    const file = path.join(os.tmpdir(), `l2-product-${Date.now()}${ext}`)
    await writeFile(file, Buffer.from(await response.arrayBuffer()))
    return file
  } catch {
    return ''
  }
}

export async function resolveProductJob(productId, options = {}) {
  const baseUrl = (options.baseUrl || process.env.OFFICE_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, '')
  const username = options.username || process.env.RSDP_BOOTSTRAP_USERNAME
  const password = options.password || process.env.RSDP_BOOTSTRAP_PASSWORD
  if (!username || !password) throw new Error('缺少 RSDP_BOOTSTRAP_USERNAME / RSDP_BOOTSTRAP_PASSWORD')

  const cookie = await login(baseUrl, username, password)
  const response = await fetch(`${baseUrl}/api/v1/office/products`, { headers: { Cookie: cookie } })
  const payload = await response.json().catch(() => null)
  if (!response.ok || payload?.code !== 200) throw new Error(`读取商品失败：${payload?.message || response.status}`)

  const products = Array.isArray(payload.data) ? payload.data : []
  const product = products.find(item => item.variantId === productId || item.id === productId || item.rspuId === productId)
  if (!product) throw new Error(`商品不存在或未同步：${productId}`)

  const category = options.category || categoryOf(product)
  const widthMm = Number(product.widthMm), depthMm = Number(product.depthMm)
  const heightMm = Number(product.heightMm) || (category === 'sofa' ? 820 : category === 'chair' ? 900 : category === 'cabinet' ? 900 : category === 'counter' ? 1100 : category === 'coffee-table' ? 450 : 750)
  if (![widthMm, depthMm, heightMm].every(value => Number.isFinite(value) && value > 0)) throw new Error(`商品尺寸不完整：${product.name}`)

  const imagePath = await downloadImage(product.imageUrl, cookie)
  const materialKey = (product.colorPrimaryName || 'neutral').trim().replace(/\s+/g, '-').toLowerCase()
  return {
    productId: product.variantId || product.id,
    variantId: product.variantId || product.id,
    productName: product.name,
    category,
    categoryEvidence: [...(Array.isArray(product.categoryPath) ? product.categoryPath : [product.categoryPath]), product.kind, product.desc].filter(Boolean).join(' / '),
    widthMm: Math.round(widthMm),
    depthMm: Math.round(depthMm),
    heightMm: Math.round(heightMm),
    hasCleanProductImage: !!imagePath,
    imagePath,
    materialKey,
  }
}
