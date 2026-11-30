/** The part of a notification this needs: its events. */
type Note = { once(event: 'click' | 'close' | 'failed', listener: () => void): unknown }

/** Holds shown notifications until they're clicked, closed or fail. A notification nothing holds
 *  can be garbage-collected, and then its click never arrives: Windows only brings the app
 *  forward instead of opening the chat. Only the newest `max` are kept. */
export class NotificationKeeper {
  private readonly held = new Set<Note>()

  constructor(private readonly max = 50) {}

  hold(note: Note): void {
    this.held.add(note)
    const release = (): void => { this.held.delete(note) }
    note.once('click', release)
    note.once('close', release)
    note.once('failed', release)
    while (this.held.size > this.max) this.held.delete(this.held.values().next().value!)
  }

  holds(note: Note): boolean {
    return this.held.has(note)
  }

  get size(): number {
    return this.held.size
  }
}
