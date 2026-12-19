/** In-memory focus history stacks (independent of browser history). */
export class FocusHistory {
    constructor(initial) {
        this.back = [];
        this.forward = [];
        this.current = initial;
    }
    getCurrent() {
        return this.current;
    }
    canBack() {
        return this.back.length > 0;
    }
    canForward() {
        return this.forward.length > 0;
    }
    /** FQCN `back` would restore without mutating stacks. */
    peekBackTarget() {
        if (!this.back.length)
            return null;
        return this.back[this.back.length - 1];
    }
    push(next) {
        if (next === this.current)
            return;
        this.back.push(this.current);
        this.forward = [];
        this.current = next;
    }
    backStep() {
        if (!this.back.length)
            return null;
        this.forward.push(this.current);
        this.current = this.back.pop();
        return this.current;
    }
    forwardStep() {
        if (!this.forward.length)
            return null;
        this.back.push(this.current);
        this.current = this.forward.pop();
        return this.current;
    }
}
