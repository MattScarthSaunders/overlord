import type { UpdateStatus } from '../Api.js';

/** Where releases are published (.github/workflows/release.yml). */
const latestReleaseUrl = 'https://api.github.com/repos/MattScarthSaunders/overlord/releases/latest';
const releasesPage = 'https://github.com/MattScarthSaunders/overlord/releases/latest';
/** The installer every release carries under a fixed name (the website's download button uses it too). */
const installerName = 'Overlord-arm64.dmg';
const firstCheckMs = 20_000;
const everyMs = 6 * 60 * 60_000;
const timeoutMs = 15_000;

type Release = {
    tag_name?: string;
    html_url?: string;
    draft?: boolean;
    prerelease?: boolean;
    assets?: Array<{ name?: string; browser_download_url?: string }>;
};

/**
 * Looks for a newer release on GitHub: shortly after start-up, then every six
 * hours while the app is open (only with the setting on, and only in the
 * built app), or whenever asked from Settings. It only tells: installing is
 * downloading the new .dmg and dragging it into Applications, as the first
 * time. One unauthenticated request, with nothing about the user in it.
 */
export class UpdateCheck {
    private status: UpdateStatus;
    private timer: ReturnType<typeof setInterval> | null = null;
    private firstTimer: ReturnType<typeof setTimeout> | null = null;
    private running: Promise<UpdateStatus> | null = null;

    constructor(
        current: string,
        private readonly automatic: () => boolean,
        private readonly notify: (status: UpdateStatus) => void,
        private readonly arch: string = process.arch,
        /** dev.json's `updateAvailable`: always say the next patch is out, without asking GitHub. */
        private readonly pretend = false,
    ) {
        this.status = {
            current,
            latest: null,
            available: false,
            downloadUrl: null,
            releaseUrl: null,
            checkedAt: null,
            checking: false,
            error: null,
        };
        if (pretend) {
            this.status = { ...this.status, ...this.pretended() };
        }
    }

    private pretended(): Partial<UpdateStatus> {
        const [major = 0, minor = 0, patch = 0] = this.status.current.split('-')[0]!.split('.').map((part) => Number.parseInt(part, 10) || 0);
        return {
            latest: `${major}.${minor}.${patch + 1}`,
            available: true,
            downloadUrl: this.arch === 'arm64' ? `${releasesPage}/download/${installerName}` : releasesPage,
            releaseUrl: releasesPage,
            checkedAt: Date.now(),
            checking: false,
            error: null,
        };
    }

    start() {
        this.firstTimer = setTimeout(() => this.checkIfOn(), firstCheckMs);
        this.timer = setInterval(() => this.checkIfOn(), everyMs);
    }

    stop() {
        if (this.firstTimer) {
            clearTimeout(this.firstTimer);
        }
        if (this.timer) {
            clearInterval(this.timer);
        }
        this.firstTimer = null;
        this.timer = null;
    }

    get(): UpdateStatus {
        return { ...this.status };
    }

    /** Look now (Settings' button, or the timer). One at a time. */
    check(): Promise<UpdateStatus> {
        this.running ??= this.look().finally(() => {
            this.running = null;
        });
        return this.running;
    }

    private checkIfOn() {
        if (this.automatic()) {
            void this.check();
        }
    }

    private async look(): Promise<UpdateStatus> {
        if (this.pretend) {
            this.set(this.pretended());
            return this.get();
        }
        this.set({ checking: true });
        try {
            const response = await fetch(latestReleaseUrl, {
                headers: {
                    Accept: 'application/vnd.github+json',
                    'User-Agent': 'Overlord-update-check',
                },
                signal: AbortSignal.timeout(timeoutMs),
            });
            if (response.status === 404) {
                // No release published yet.
                this.set({ checking: false, checkedAt: Date.now(), error: null, latest: null, available: false });
                return this.get();
            }
            if (!response.ok) {
                throw new Error(`GitHub answered ${response.status}`);
            }
            const release = (await response.json()) as Release;
            const latest = release.tag_name?.replace(/^v/, '') ?? null;
            if (!latest || release.draft || release.prerelease) {
                throw new Error('No release to compare with');
            }
            const installer = release.assets?.find((asset) => asset.name === installerName)?.browser_download_url ?? null;
            this.set({
                checking: false,
                checkedAt: Date.now(),
                error: null,
                latest,
                available: isNewer(latest, this.status.current),
                releaseUrl: release.html_url ?? null,
                // The .dmg is for Apple silicon; other Macs get the release page.
                downloadUrl: this.arch === 'arm64' ? installer ?? release.html_url ?? null : release.html_url ?? null,
            });
        } catch (caught) {
            const message = caught instanceof Error ? caught.message : String(caught);
            console.warn('[update] check failed:', message);
            this.set({ checking: false, checkedAt: Date.now(), error: `Couldn't check for updates: ${message}` });
        }
        return this.get();
    }

    private set(change: Partial<UpdateStatus>) {
        this.status = { ...this.status, ...change };
        this.notify(this.get());
    }
}

/** Whether version a (x.y.z) is later than b. */
export function isNewer(a: string, b: string): boolean {
    const parts = (version: string) => version.split('-')[0]!.split('.').map((part) => Number.parseInt(part, 10) || 0);
    const left = parts(a);
    const right = parts(b);
    for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
        const difference = (left[i] ?? 0) - (right[i] ?? 0);
        if (difference !== 0) {
            return difference > 0;
        }
    }
    return false;
}
