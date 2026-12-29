// Chrome serializes this function into the active document's isolated world.
// Keep it self-contained. The page receives values only after all checks pass.
export function fillLogin(origin, account, password) {
  const page = new URL(location.href)
  if (window !== window.top || document.visibilityState !== 'visible' ||
      page.protocol !== 'https:' || page.origin !== origin || page.username || page.password) {
    return 'wrong-site'
  }

  function usable(input) {
    if (input.matches(':disabled, [readonly]') ||
        input.closest('[hidden], [inert], [aria-hidden="true" i]') ||
        !input.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false
    const rect = input.getBoundingClientRect()
    return rect.width >= 12 && rect.height >= 12 &&
      document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === input
  }

  const inputs = Array.from(document.querySelectorAll('input'))
  const passwords = inputs.filter(input => input.type === 'password')
  if (passwords.length > 1) return 'ambiguous'
  const secret = passwords[0]
  if (!secret || !secret.form || !usable(secret)) return 'no-form'
  const form = secret.form

  // Read attributes directly so a named form control cannot shadow a property.
  const attr = (element, key) => Element.prototype.getAttribute.call(element, key)
  const baseTarget = document.querySelector('base[target]')?.getAttribute('target')
  function safeDestination(element) {
    const prefix = element === form ? '' : 'form'
    const method = attr(element, prefix + 'method') ?? attr(form, 'method')
    const target = attr(element, prefix + 'target') ?? attr(form, 'target') ?? baseTarget
    if (method?.toLowerCase() !== 'post' || (target && target.toLowerCase() !== '_self')) return false
    const action = attr(element, prefix + 'action') ?? attr(form, 'action')
    try {
      const url = new URL(action || page.href, document.baseURI)
      return url.protocol === 'https:' && url.origin === origin && !url.username && !url.password
    } catch { return false }
  }
  if (!safeDestination(form)) return 'unsafe-form'
  for (const button of document.querySelectorAll('button, input')) {
    if (button.form === form && ['submit', 'image'].includes(button.type) && !safeDestination(button)) {
      return 'unsafe-form'
    }
  }

  const controls = inputs.filter(input => input.form === form)
  const hint = input => (attr(input, 'autocomplete') || '').toLowerCase().split(/\s+/)
  const purpose = [attr(form, 'name'), attr(form, 'id'), attr(form, 'action')].join(' ')
  if (controls.some(input => hint(input).includes('new-password')) ||
      hint(secret).includes('one-time-code') ||
      /new|confirm|repeat|register|signup/i.test(secret.name + ' ' + secret.id) ||
      /register|sign[-_]?up|(?:change|reset)[-_]?password/i.test(purpose)) return 'unsafe-form'
  const names = controls.filter(input => {
    if (!['text', 'email', 'tel'].includes(input.type)) return false
    const tokens = hint(input)
    if (tokens.includes('one-time-code')) return false
    return tokens.includes('username') || tokens.includes('email') || input.type === 'email' ||
      /^(?:user(?:name|id)?|login|email|identifier)$/i.test(input.name) ||
      /^(?:user(?:name|id)?|login|email|identifier)$/i.test(input.id)
  })
  if (names.length > 1) return 'ambiguous'
  const username = names[0]
  if (username && (!usable(username) || !account)) return 'no-form'
  if (!password || /[\r\n]/.test(password) || /[\r\n]/.test(account) ||
      (secret.maxLength >= 0 && password.length > secret.maxLength) ||
      (username && username.maxLength >= 0 && account.length > username.maxLength)) return 'unsafe-form'

  if (username) username.value = account
  secret.value = password
  for (const input of username ? [username, secret] : [secret]) {
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }
  return 'filled'
}
