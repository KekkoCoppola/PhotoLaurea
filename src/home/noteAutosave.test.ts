import { afterEach, describe, expect, test, vi } from 'vitest'
import { AUTOSAVE_DEBOUNCE_MS, NoteAutosaver, type SaveStatus } from './noteAutosave'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (err: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

afterEach(() => {
  vi.useRealTimers()
})

describe('NoteAutosaver', () => {
  test('salva automaticamente solo dopo che si smette di scrivere, mostrando saving e poi saved', async () => {
    vi.useFakeTimers()
    const statuses: SaveStatus[] = []
    const call = deferred<void>()
    const save = vi.fn(() => call.promise)
    const saver = new NoteAutosaver({ initialText: 'Ciao', save, onStatus: s => statuses.push(s) })

    saver.onChange('Ciao ')
    expect(save).not.toHaveBeenCalled()

    saver.onChange('Ciao a')
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS - 100)
    expect(save).not.toHaveBeenCalled()

    saver.onChange('Ciao a tutti  ')
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS - 100)
    expect(save).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(100)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith('Ciao a tutti')
    expect(statuses).toEqual(['saving'])

    call.resolve()
    await Promise.resolve()
    expect(statuses).toEqual(['saving', 'saved'])
  })

  test('tornare al testo già salvato prima della pausa annulla il salvataggio', async () => {
    vi.useFakeTimers()
    const statuses: SaveStatus[] = []
    const save = vi.fn(async () => {})
    const saver = new NoteAutosaver({ initialText: 'Ciao', save, onStatus: s => statuses.push(s) })

    saver.onChange('Ciao!')
    saver.onChange('Ciao')
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS + 100)

    expect(save).not.toHaveBeenCalled()
    expect(statuses).toEqual([])
  })

  test('una nuova modifica durante il salvataggio in corso accoda un solo salvataggio finale', async () => {
    vi.useFakeTimers()
    const statuses: SaveStatus[] = []
    const first = deferred<void>()
    const second = deferred<void>()
    const save = vi.fn()
      .mockImplementationOnce(() => first.promise)
      .mockImplementationOnce(() => second.promise)
    const saver = new NoteAutosaver({ initialText: 'Uno', save, onStatus: s => statuses.push(s) })

    saver.onChange('Uno due')
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS)
    expect(save).toHaveBeenCalledWith('Uno due')
    expect(statuses).toEqual(['saving'])

    // Modifica mentre il primo salvataggio è ancora in corso
    saver.onChange('Uno due tre')
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS)
    expect(save).toHaveBeenCalledTimes(1)

    first.resolve()
    await Promise.resolve()
    expect(save).toHaveBeenCalledTimes(2)
    expect(save).toHaveBeenLastCalledWith('Uno due tre')
    expect(statuses).toEqual(['saving'])

    second.resolve()
    await Promise.resolve()
    expect(statuses).toEqual(['saving', 'saved'])
  })

  test('flush salva subito (su blur o chiusura) senza duplicare una richiesta identica già in corso', async () => {
    vi.useFakeTimers()
    const statuses: SaveStatus[] = []
    const first = deferred<void>()
    const save = vi.fn(() => first.promise)
    const saver = new NoteAutosaver({ initialText: 'Ciao', save, onStatus: s => statuses.push(s) })

    saver.onChange('Ciao mondo')
    saver.flush()
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith('Ciao mondo')

    // Secondo flush (es. chiusura dopo blur) con stesso testo non ri-invia
    saver.flush()
    expect(save).toHaveBeenCalledTimes(1)

    first.resolve()
    await Promise.resolve()
    expect(statuses).toEqual(['saving', 'saved'])
  })

  test('testo vuoto non salva e segnala empty dopo la pausa', async () => {
    vi.useFakeTimers()
    const statuses: SaveStatus[] = []
    const save = vi.fn(async () => {})
    const saver = new NoteAutosaver({ initialText: 'Ciao', save, onStatus: s => statuses.push(s) })

    saver.onChange('   ')
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS)
    expect(save).not.toHaveBeenCalled()
    expect(statuses).toEqual(['empty'])

    saver.onChange('Nuovo')
    expect(statuses).toEqual(['empty', 'idle'])
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS)
    expect(save).toHaveBeenCalledWith('Nuovo')
    expect(statuses).toEqual(['empty', 'idle', 'saving', 'saved'])
  })

  test('errore di rete imposta error e retry recupera', async () => {
    vi.useFakeTimers()
    const statuses: SaveStatus[] = []
    const save = vi.fn()
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce(undefined)
    const saver = new NoteAutosaver({ initialText: 'Ciao', save, onStatus: s => statuses.push(s) })

    saver.onChange('Ciao!')
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS)
    await Promise.resolve()
    expect(statuses).toEqual(['saving', 'error'])

    saver.retry()
    await Promise.resolve()
    expect(save).toHaveBeenCalledTimes(2)
    expect(statuses).toEqual(['saving', 'error', 'saving', 'saved'])
  })

  test('dispose cancella i timer e ignora risposte tardive (es. dopo eliminazione)', async () => {
    vi.useFakeTimers()
    const statuses: SaveStatus[] = []
    const pending = deferred<void>()
    const save = vi.fn(() => pending.promise)
    const saver = new NoteAutosaver({ initialText: 'Ciao', save, onStatus: s => statuses.push(s) })

    saver.onChange('Ciao!')
    await vi.advanceTimersByTimeAsync(AUTOSAVE_DEBOUNCE_MS)
    expect(statuses).toEqual(['saving'])

    saver.dispose()
    pending.resolve()
    await Promise.resolve()
    expect(statuses).toEqual(['saving'])
  })
})
