import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../api/client', () => {
  class ApiError extends Error {
    code: string
    constructor(code: string) { super(code); this.code = code }
  }
  return { ApiError, callApi: vi.fn() }
})

import { ApiError, callApi } from '../api/client'
import { createReactionStore, viewOf } from './reactions'

const api = vi.mocked(callApi)

describe('viewOf', () => {
  it('counts toasts and knows mine, ignoring case', () => {
    expect(viewOf({ b: ['Giulia', 'Kekko'] }, 'kekko')).toEqual({ toasts: 2, mine: true, who: ['Giulia', 'Kekko'] })
    expect(viewOf(undefined, 'Kekko')).toEqual({ toasts: 0, mine: false, who: [] })
  })

  it('applies what this phone just did on top of the server value', () => {
    expect(viewOf({ b: ['Kekko'] }, 'Kekko', false)).toEqual({ toasts: 0, mine: false, who: [] })
    expect(viewOf({ b: ['Giulia'] }, 'Kekko', true).who).toEqual(['Giulia', 'Kekko'])
    expect(viewOf({ b: ['Kekko', 'Giulia'] }, 'kekko', true).who).toEqual(['Kekko', 'Giulia'])
  })

  it('ignores the old impronte still saved on the server', () => {
    const old = { b: ['Giulia'], i: [{ n: 'Paolo', x: 0.2, y: 0.3 }] }
    expect(viewOf(old, 'Kekko')).toEqual({ toasts: 1, mine: false, who: ['Giulia'] })
  })
})

describe('store', () => {
  beforeEach(() => { api.mockReset(); vi.useRealTimers() })

  it('shows a toast at once and keeps the server answer', async () => {
    api.mockResolvedValue({ id: 'f1', reactions: { b: ['Kekko'] } })
    const s = createReactionStore()
    s.setSession('C', 'Kekko')
    s.setToast('f1', true)
    expect(s.view('f1').mine).toBe(true)
    await s.idle()
    expect(api).toHaveBeenCalledWith('react', { code: 'C', name: 'Kekko', id: 'f1', tipo: 'brindisi' })
    expect(s.view('f1').toasts).toBe(1)
  })

  it('ignores a feed answer requested before the confirmation', async () => {
    api.mockResolvedValue({ id: 'f1', reactions: { b: ['Kekko'] } })
    const s = createReactionStore()
    s.setSession('C', 'Kekko')
    const before = Date.now() - 1000
    s.setToast('f1', true)
    await s.idle()
    s.applyServer({}, before)
    expect(s.view('f1').toasts).toBe(1)
    s.applyServer({}, Date.now() + 1)
    expect(s.view('f1').toasts).toBe(0)
  })

  it('rolls back when the server refuses', async () => {
    api.mockRejectedValue(new ApiError('FORBIDDEN'))
    const s = createReactionStore()
    s.setSession('C', 'Kekko')
    s.setToast('f1', true)
    expect(s.view('f1').toasts).toBe(1)
    await s.idle()
    expect(s.view('f1').toasts).toBe(0)
  })

  it('retries network errors', async () => {
    vi.useFakeTimers()
    api.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValue({ id: 'f1', reactions: { b: ['Kekko'] } })
    const s = createReactionStore()
    s.setSession('C', 'Kekko')
    s.setToast('f1', true)
    await vi.advanceTimersByTimeAsync(5000)
    expect(api).toHaveBeenCalledTimes(2)
    expect(s.view('f1').toasts).toBe(1)
  })
})
