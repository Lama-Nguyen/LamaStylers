const DONE_KEY_PREFIX = 'onboarding_done_v1'

function doneKey(uid) {
  return uid ? `${DONE_KEY_PREFIX}_${uid}` : DONE_KEY_PREFIX
}

export function isOnboardingDone(uid) {
  if (uid && localStorage.getItem(doneKey(uid))) return true
  return Boolean(localStorage.getItem(DONE_KEY_PREFIX))
}

export function markOnboardingDone(uid) {
  localStorage.setItem(doneKey(uid), '1')
  localStorage.setItem(DONE_KEY_PREFIX, '1')
}
