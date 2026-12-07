export default defineNuxtRouteMiddleware(async (to) => {
  if (!authEnabled || to.name === 'login') return
  const user = await useAuth().me()
  if (!user) {
    if (to.fullPath === '/') return navigateTo('/login')
    return navigateTo({ path: '/login', query: { redirect: to.fullPath } })
  }
})
