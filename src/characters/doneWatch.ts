import { useLiveRefresh } from '../composables/useLiveRefresh.js';
import { noteThreadActivity } from './WaveAck.js';

/**
 * Threads finish in every workspace, not only the one on screen. The camp and
 * the open threads view look at every open workspace on each refresh, so a
 * thread finishing anywhere is noticed then (its done sound, its wave). A
 * single workspace's view looks only at its own threads: while it's open, this
 * watches the others, so their done sound plays when they finish, not late,
 * when you next look at them.
 *
 * `onScreen` says what the view on screen already watches: 'all', or the one
 * workspace it shows.
 */
export function watchThreadsElsewhere(onScreen: () => 'all' | string | null) {
    const live = useLiveRefresh(async () => {
        const covered = onScreen();
        if (covered === 'all') {
            return;
        }
        const workspaces = await window.overlordApp.listWorkspaces();
        for (const workspace of workspaces) {
            if (workspace.id === covered) {
                continue;
            }
            const threads = await window.overlordApp.listThreads(workspace.id);
            for (const thread of threads) {
                noteThreadActivity(thread.id, workspace.id, thread.activity);
            }
        }
    });
    return live;
}
