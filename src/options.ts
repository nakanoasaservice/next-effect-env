export interface Options {
  /** The files that declare public variables. Default: `**\/*.env.ts` */
  readonly files?: string;
  /**
   * Which of those files to replace with their values when they are bundled, so
   * that the browser downloads neither Effect nor the declarations. Their
   * exports must be plain values.
   */
  readonly inline?: string;
}
