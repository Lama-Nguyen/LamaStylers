const normalizeBalance = (value) => {
  if (value === Number.POSITIVE_INFINITY) return value
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, number) : 0
}

/**
 * Small synchronous balance ledger for optimistic UI quota checks.
 * React state is only the rendered snapshot; this ledger is the source used
 * by consume(), so callers never depend on when React runs a state updater.
 */
export function createCreditBalance(initialBalance = 0) {
  let balance = normalizeBalance(initialBalance)

  const set = (nextBalance) => {
    balance = normalizeBalance(nextBalance)
    return balance
  }

  const add = (amount = 1) => {
    const increment = Number(amount)
    if (balance === Number.POSITIVE_INFINITY) return balance
    balance = Math.max(0, balance + (Number.isFinite(increment) ? increment : 0))
    return balance
  }

  const consume = () => {
    if (balance === Number.POSITIVE_INFINITY) return true
    if (balance <= 0) return false
    balance -= 1
    return true
  }

  return {
    get: () => balance,
    set,
    add,
    refund: () => add(1),
    consume,
  }
}
