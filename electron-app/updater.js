const https = require('https');
const { dialog, shell } = require('electron');
const pkg = require('./package.json');

const GITHUB_REPO = 'djedi/DailyNotes';
const RELEASES_API_URL = `https://api.github.com/repos/${GITHUB_REPO}/releases/latest`;
const RELEASES_PAGE_URL = `https://github.com/${GITHUB_REPO}/releases/latest`;

function fetchLatestRelease() {
  return new Promise((resolve, reject) => {
    const req = https.get(
      RELEASES_API_URL,
      {
        headers: {
          'User-Agent': `DailyNotes-Desktop/${pkg.version}`,
          Accept: 'application/vnd.github+json',
        },
        timeout: 8000,
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`GitHub API responded with status ${res.statusCode}`));
          return;
        }
        let body = '';
        res.on('data', (chunk) => {
          body += chunk;
        });
        res.on('end', () => {
          try {
            resolve(JSON.parse(body));
          } catch (err) {
            reject(err);
          }
        });
      }
    );

    req.on('error', reject);
    req.on('timeout', () => {
      req.destroy(new Error('Update check timed out'));
    });
  });
}

function normalizeTag(tag) {
  return String(tag || '').trim().replace(/^v/i, '');
}

function isNewerRelease(currentTag, latestTag) {
  const current = normalizeTag(currentTag);
  const latest = normalizeTag(latestTag);
  if (!latest) return false;
  if (!current) return false; // Dev build without a releaseTag
  if (current === latest) return false;
  // DailyNotes tags follow YYYY.MM.DD-## which sort lexicographically
  return latest > current;
}

async function checkForUpdates({ silent = true, parentWindow = null } = {}) {
  try {
    const release = await fetchLatestRelease();
    const latestTag = release.tag_name || '';
    const currentTag = pkg.releaseTag || '';
    const releaseUrl = release.html_url || RELEASES_PAGE_URL;

    if (isNewerRelease(currentTag, latestTag)) {
      const result = await dialog.showMessageBox(parentWindow || undefined, {
        type: 'info',
        title: 'Update Available',
        message: `DailyNotes ${latestTag} is available`,
        detail: `You are currently running ${currentTag || pkg.version}. Would you like to open the GitHub Releases page to download the latest version?`,
        buttons: ['Download Update', 'Later'],
        defaultId: 0,
        cancelId: 1,
      });

      if (result.response === 0) {
        await shell.openExternal(releaseUrl);
      }
      return { updateAvailable: true, latestTag };
    }

    if (!silent) {
      await dialog.showMessageBox(parentWindow || undefined, {
        type: 'info',
        title: 'No Updates Available',
        message: 'You are up to date!',
        detail: currentTag
          ? `DailyNotes ${currentTag} is the latest release.`
          : `Running development build (${pkg.version}). Latest GitHub release: ${latestTag || 'unknown'}.`,
        buttons: ['OK'],
      });
    }
    return { updateAvailable: false, latestTag };
  } catch (err) {
    if (!silent) {
      await dialog.showMessageBox(parentWindow || undefined, {
        type: 'warning',
        title: 'Update Check Failed',
        message: 'Could not check for updates.',
        detail: err.message || 'Unable to reach GitHub.',
        buttons: ['OK'],
      });
    }
    return { updateAvailable: false, error: err.message };
  }
}

module.exports = { checkForUpdates };
