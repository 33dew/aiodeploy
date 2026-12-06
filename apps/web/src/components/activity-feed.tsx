import type { AuditEvent } from "@aiodeploy/shared";
import { describeEvent } from "@/lib/activity";
import { formatRelative } from "@/lib/format";

export function ActivityFeed({ events }: { events: AuditEvent[] }) {
  if (events.length === 0) {
    return <p className="faint m-0 px-4 py-6 text-center">No activity yet.</p>;
  }
  return (
    <ol className="m-0 flex list-none flex-col px-4 py-3.5">
      {events.map((event, index) => {
        const view = describeEvent(event);
        return (
          <li key={event.id} className="flex items-start gap-3 pb-3.5">
            <span className="flex flex-col items-center self-stretch">
              <span
                className={`st-${view.tone} inline-flex size-6 items-center justify-center rounded-full`}
              >
                <view.icon size={12} strokeWidth={2} aria-hidden="true" />
              </span>
              {index < events.length - 1 ? <span className="mt-1 w-px flex-1 bg-bd" /> : null}
            </span>
            <span className="flex min-w-0 flex-col gap-0.5 pt-0.5">
              <span style={{ fontSize: 12.5 }}>{view.text}</span>
              <span
                className="faint"
                style={{ fontSize: 11.5 }}
                title={new Date(event.createdAt).toLocaleString()}
              >
                {formatRelative(event.createdAt)}
                {event.ip ? <span className="mono"> · {event.ip}</span> : null}
              </span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function ActivityFeedSkeleton() {
  return (
    <div className="flex flex-col gap-4 px-4 py-4">
      {[0, 1, 2, 3].map((key) => (
        <div key={key} className="flex items-center gap-3">
          <span className="skel size-6 rounded-full" />
          <span className="flex flex-1 flex-col gap-1.5">
            <span className="skel" style={{ height: 11, width: "70%" }} />
            <span className="skel" style={{ height: 9, width: "30%" }} />
          </span>
        </div>
      ))}
    </div>
  );
}
