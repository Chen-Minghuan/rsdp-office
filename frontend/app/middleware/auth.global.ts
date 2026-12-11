export default defineNuxtRouteMiddleware(async (to) => {
  if (!authEnabled || to.name === 'login') return
  const user = await useAuth().me()
  if (!user) {
    if (to.fullPath === '/') return navigateTo('/login')
    return navigateTo({ path: '/login', query: { redirect: to.fullPath } })
  }
  if (user.role === 'DATA_ENTRY') {
    const path = to.path.replace(/\/+$/, '')
    const catalog = path === '/products' || path.startsWith('/products/')
    if ((!catalog && path !== '/favorites') || /^\/products\/admin(?:\/|$)/i.test(path) || to.query.selectFor === '1') {
      return navigateTo('/products/local', { replace: true })
    }
  }
})
