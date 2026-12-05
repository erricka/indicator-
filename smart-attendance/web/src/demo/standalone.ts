import { installDemoApi, onDemoChange, resetDemo } from './install';

/** Build entry for pages that are not part of the web app (the phone app, the landing page). */
installDemoApi();
(globalThis as Record<string, unknown>).khattDemo = { onChange: onDemoChange, reset: resetDemo };
