/**
 * 按键排队的任务队列：同一个键的任务按提交顺序逐个执行，不同键的可以同时执行，
 * 同时执行的总数不超过 `concurrency`。
 */
export class KeyedQueue {
  private readonly waiting: Array<{ key: string; run: () => Promise<void> }> = [];
  private readonly busy = new Set<string>();
  private idleWaiters: Array<() => void> = [];

  public constructor(private readonly concurrency: number) {}

  /** 还没做完的任务数（含正在执行的）。 */
  public get size(): number {
    return this.waiting.length + this.busy.size;
  }

  /** 排进队列；返回任务自己的结果，一个任务失败不影响后面的。 */
  public run<T>(key: string, task: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      this.waiting.push({
        key,
        run: () => Promise.resolve().then(task).then(resolve, reject),
      });
      this.startNext();
    });
  }

  /** 等到队列全部做完。 */
  public async idle(): Promise<void> {
    if (this.size > 0) {
      await new Promise<void>((resolve) => this.idleWaiters.push(resolve));
    }
  }

  private startNext(): void {
    while (this.busy.size < this.concurrency) {
      const index = this.waiting.findIndex(({ key }) => !this.busy.has(key));
      const next = this.waiting[index];
      if (!next) {
        break;
      }
      this.waiting.splice(index, 1);
      this.busy.add(next.key);
      void next.run().finally(() => {
        this.busy.delete(next.key);
        this.startNext();
      });
    }
    if (this.size === 0) {
      const waiters = this.idleWaiters;
      this.idleWaiters = [];
      waiters.forEach((resolve) => resolve());
    }
  }
}
