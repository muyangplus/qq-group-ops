/** 记住最近见过的一批 id，用来认出重复推送的事件；满了先忘最早的。 */
export class RecentIds {
  private readonly seen = new Set<string>();

  public constructor(private readonly capacity: number) {}

  public has(id: string): boolean {
    return this.seen.has(id);
  }

  public add(id: string): void {
    this.seen.add(id);
    if (this.seen.size > this.capacity) {
      const [oldest] = this.seen;
      this.seen.delete(oldest!);
    }
  }
}
