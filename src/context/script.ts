import type { Context } from ".";
import { RestoreContext } from "./restore";

export class VirtualScriptContext {
  private readonly originalCode: string;

  public readonly restoreContext: RestoreContext;

  public script = "";

  private consumedIndex = 0;

  public constructor(ctx: Context) {
    this.originalCode = ctx.code;
    this.restoreContext = new RestoreContext(ctx);
  }

  public skipOriginalOffset(offset: number): void {
    this.consumedIndex += offset;
  }

  public skipUntilOriginalOffset(offset: number): void {
    this.consumedIndex = Math.max(offset, this.consumedIndex);
  }

  /** Append source up to index, or return false if it was already consumed. */
  public appendOriginal(index: number, replacementToken?: string): boolean {
    if (this.consumedIndex >= index) {
      return false;
    }
    this.restoreContext.addOffset({
      original: this.consumedIndex,
      dist: this.script.length,
    });
    this.script +=
      replacementToken ?? this.originalCode.slice(this.consumedIndex, index);
    if (replacementToken != null) {
      // Only the boundaries of a single token need mapping. Anchor its
      // last character too, since range ends use the preceding offset.
      this.restoreContext.addOffset({
        original: index - 1,
        dist: this.script.length - 1,
      });
    }
    this.consumedIndex = index;
    return true;
  }

  public appendVirtualScript(virtualFragment: string): void {
    const start = this.script.length;
    this.script += virtualFragment;
    this.restoreContext.addVirtualFragmentRange(start, this.script.length);
  }
}
