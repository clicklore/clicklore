import type { AssistantMessage, AssistantThread } from '@clicklore/protocol/api';
import { and, asc, desc, eq } from 'drizzle-orm';
import type { Db } from '../db/client';
import { assistantMessages, assistantThreads } from '../db/schema';
import type { TraceEntry } from './agent';

type ThreadRow = typeof assistantThreads.$inferSelect;
type MessageRow = typeof assistantMessages.$inferSelect;

const MAX_THREADS = 50;
const TITLE_MAX = 80;

/** Threads belong to one user in one project; every lookup is scoped by both. */
export class AssistantStore {
  constructor(private readonly db: Db) {}

  async createThread(
    projectId: number,
    userId: string,
    question: string,
  ): Promise<AssistantThread> {
    const [row] = await this.db
      .insert(assistantThreads)
      .values({ projectId, userId, title: titleFrom(question) })
      .returning();
    return toThread(row!);
  }

  async thread(
    projectId: number,
    userId: string,
    threadId: string,
  ): Promise<AssistantThread | null> {
    const [row] = await this.db
      .select()
      .from(assistantThreads)
      .where(
        and(
          eq(assistantThreads.id, threadId),
          eq(assistantThreads.projectId, projectId),
          eq(assistantThreads.userId, userId),
        ),
      );
    return row ? toThread(row) : null;
  }

  async threads(projectId: number, userId: string): Promise<AssistantThread[]> {
    const rows = await this.db
      .select()
      .from(assistantThreads)
      .where(and(eq(assistantThreads.projectId, projectId), eq(assistantThreads.userId, userId)))
      .orderBy(desc(assistantThreads.updatedAt))
      .limit(MAX_THREADS);
    return rows.map(toThread);
  }

  async deleteThread(projectId: number, userId: string, threadId: string): Promise<boolean> {
    const deleted = await this.db
      .delete(assistantThreads)
      .where(
        and(
          eq(assistantThreads.id, threadId),
          eq(assistantThreads.projectId, projectId),
          eq(assistantThreads.userId, userId),
        ),
      )
      .returning({ id: assistantThreads.id });
    return deleted.length > 0;
  }

  async messages(threadId: string): Promise<AssistantMessage[]> {
    const rows = await this.db
      .select()
      .from(assistantMessages)
      .where(eq(assistantMessages.threadId, threadId))
      .orderBy(asc(assistantMessages.createdAt));
    return rows.map(toMessage);
  }

  async addMessage(
    threadId: string,
    message: Pick<AssistantMessage, 'role' | 'content' | 'steps' | 'usage'> & {
      trace?: TraceEntry[];
    },
  ): Promise<AssistantMessage> {
    const [row] = await this.db
      .insert(assistantMessages)
      .values({
        threadId,
        role: message.role,
        content: message.content,
        steps: message.steps,
        usage: message.usage,
        trace: message.trace ?? null,
      })
      .returning();
    await this.db
      .update(assistantThreads)
      .set({ updatedAt: new Date() })
      .where(eq(assistantThreads.id, threadId));
    return toMessage(row!);
  }
}

/** The first question, cut at a word boundary. */
export function titleFrom(question: string): string {
  const clean = question.replace(/\s+/g, ' ').trim();
  if (clean.length <= TITLE_MAX) return clean;
  const cut = clean.slice(0, TITLE_MAX - 1);
  const space = cut.lastIndexOf(' ');
  return `${space > TITLE_MAX / 2 ? cut.slice(0, space) : cut}…`;
}

function toThread(row: ThreadRow): AssistantThread {
  return {
    id: row.id,
    title: row.title,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toMessage(row: MessageRow): AssistantMessage {
  return {
    id: row.id,
    role: row.role,
    content: row.content,
    steps: row.steps,
    createdAt: row.createdAt.toISOString(),
    usage: row.usage ?? null,
  };
}
