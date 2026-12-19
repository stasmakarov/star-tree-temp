/** In-memory focus history stacks (independent of browser history). */

export class FocusHistory {
    private back: string[] = []
    private forward: string[] = []
    private current: string

    constructor(initial: string) {
        this.current = initial
    }

    getCurrent(): string {
        return this.current
    }

    canBack(): boolean {
        return this.back.length > 0
    }

    canForward(): boolean {
        return this.forward.length > 0
    }

    /** FQCN `back` would restore without mutating stacks. */
    peekBackTarget(): string | null {
        if (!this.back.length) return null
        return this.back[this.back.length - 1]!
    }

    push(next: string): void {
        if (next === this.current) return
        this.back.push(this.current)
        this.forward = []
        this.current = next
    }

    backStep(): string | null {
        if (!this.back.length) return null
        this.forward.push(this.current)
        this.current = this.back.pop()!
        return this.current
    }

    forwardStep(): string | null {
        if (!this.forward.length) return null
        this.back.push(this.current)
        this.current = this.forward.pop()!
        return this.current
    }
}