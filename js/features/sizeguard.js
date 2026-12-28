// Warn before opening very large files.
import { app } from '../app.js';
import { confirmBox } from '../ui.js';

export const LIMIT = 50 * 1024 * 1024;

export default function sizeguard() {
  app.openChecks.push(async (file) => {
    if (file.size <= LIMIT) return true;
    const mb = (file.size / 1024 / 1024).toFixed(1);
    return confirmBox('Large file',
      `"${file.name}" is ${mb} MB, which is more than 50 MB. Opening it may be slow or make your browser run out of memory. Open it anyway?`,
      'Open anyway');
  });
}
