import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_DEV_LAUNCHER_DIR = resolve(SCRIPT_DIR, '..', 'node_modules', 'expo-dev-launcher');

function normalizeNewlines(text) {
  return text.replace(/\r\n/g, '\n');
}

function replaceOnce(source, search, replacement, label) {
  const normalizedSource = normalizeNewlines(source);
  const normalizedSearch = normalizeNewlines(search);
  const normalizedReplacement = normalizeNewlines(replacement);

  const firstIndex = normalizedSource.indexOf(normalizedSearch);
  if (firstIndex === -1) {
    throw new Error(`Could not find expected snippet for ${label}`);
  }
  if (normalizedSource.indexOf(normalizedSearch, firstIndex + 1) !== -1) {
    throw new Error(`Found multiple matches for ${label}`);
  }

  return (
    normalizedSource.slice(0, firstIndex) +
    normalizedReplacement +
    normalizedSource.slice(firstIndex + normalizedSearch.length)
  );
}

export function patchControllerInterface(source) {
  const normalized = normalizeNewlines(source);
  if (normalized.includes('val isLoadingApp: Boolean')) {
    return { content: source, changed: false };
  }

  const updated = replaceOnce(
    normalized,
    `  val manifest: Manifest?
  val manifestURL: Uri?
  val mode: DevLauncherController.Mode
  val appHost: ReactHost`,
    `  val manifest: Manifest?
  val manifestURL: Uri?
  val mode: DevLauncherController.Mode

  /**
   * Whether \`loadApp\` or \`loadEmbeddedBundle\` is in progress. A reload request must not run while
   * this is \`true\`, because the new activity requires that no React context exists yet.
   */
  val isLoadingApp: Boolean
  val appHost: ReactHost`,
    'DevLauncherControllerInterface.isLoadingApp'
  );

  return { content: updated, changed: true };
}

export function patchDevSupportManager(source) {
  const normalized = normalizeNewlines(source);
  if (normalized.includes('override fun handleReloadJS()')) {
    return { content: source, changed: false };
  }

  const updated = replaceOnce(
    normalized,
    `  override val jSBundleURLForRemoteDebugging: String? = null

  override fun showNewJavaError(message: String?, e: Throwable) {`,
    `  override val jSBundleURLForRemoteDebugging: String? = null

  override fun handleReloadJS() {
    // \`loadApp\` has destroyed the ReactHost and is starting a new activity, which creates the
    // React context. \`ReactHost.reload()\` waits for the destroy and then creates a context too,
    // so the new activity finds a context and the app loader throws. The new activity loads the
    // latest bundle, so this reload is not needed.
    if (controller?.isLoadingApp == true) {
      Log.i("DevLauncher", "Ignoring a reload request because an app load is in progress.")
      hideRedboxDialog()
      return
    }
    super.handleReloadJS()
  }

  override fun showNewJavaError(message: String?, e: Throwable) {`,
    'DevLauncherBridgelessDevSupportManager.handleReloadJS'
  );

  return { content: updated, changed: true };
}

export function patchController(source) {
  let content = normalizeNewlines(source);
  let changed = false;

  if (!content.includes('import kotlinx.coroutines.suspendCancellableCoroutine')) {
    content = replaceOnce(
      content,
      `import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch`,
      `import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.coroutines.resume`,
      'DevLauncherController coroutine imports'
    );
    changed = true;
  }

  if (!content.includes('override val isLoadingApp: Boolean')) {
    content = replaceOnce(
      content,
      `  private var appIsLoading = false

  private val _isLoadingToBundler = mutableStateOf(false)`,
      `  private var appIsLoading = false

  override val isLoadingApp: Boolean
    get() = synchronized(this) { appIsLoading }

  private val _isLoadingToBundler = mutableStateOf(false)`,
      'DevLauncherController.isLoadingApp'
    );
    changed = true;
  }

  if (
    content.includes(
      `    try {
      ensureHostWasCleared(appHost, activityToBeInvalidated = mainActivity)
      (updatesInterface as UpdatesDevLauncherInterface?)?.reset()`
    )
  ) {
    content = replaceOnce(
      content,
      `    try {
      ensureHostWasCleared(appHost, activityToBeInvalidated = mainActivity)
      (updatesInterface as UpdatesDevLauncherInterface?)?.reset()`,
      `    try {
      ensureHostWasClearedAsync(appHost, activityToBeInvalidated = mainActivity)
      (updatesInterface as UpdatesDevLauncherInterface?)?.reset()`,
      'DevLauncherController.loadApp initial host clear'
    );
    changed = true;
  }

  if (
    content.includes(
      `      if (launchAppLoader(result.appLoader)) {
        latestLoadedApp = result.resolvedUrl
        result.devLauncherUrl?.let { devLauncherUrl ->
          recentlyOpedAppsRegistry.appWasOpened(devLauncherUrl.url.toString(), devLauncherUrl.queryParams, manifest)
        }
      } else {
        // The app couldn't be loaded. For now, we just return to the launcher.
        mode = Mode.LAUNCHER`
    )
  ) {
    content = replaceOnce(
      content,
      `      if (launchAppLoader(result.appLoader)) {
        latestLoadedApp = result.resolvedUrl
        result.devLauncherUrl?.let { devLauncherUrl ->
          recentlyOpedAppsRegistry.appWasOpened(devLauncherUrl.url.toString(), devLauncherUrl.queryParams, manifest)
        }
      } else {
        // The app couldn't be loaded. For now, we just return to the launcher.
        mode = Mode.LAUNCHER`,
      `      ensureHostWasClearedAsync(appHost)

      if (launchAppLoader(result.appLoader)) {
        latestLoadedApp = result.resolvedUrl
        result.devLauncherUrl?.let { devLauncherUrl ->
          recentlyOpedAppsRegistry.appWasOpened(devLauncherUrl.url.toString(), devLauncherUrl.queryParams, manifest)
        }
      } else {
        synchronized(this) {
          appIsLoading = false
        }
        // The app couldn't be loaded. For now, we just return to the launcher.
        mode = Mode.LAUNCHER`,
      'DevLauncherController.loadApp pre-launch host clear and appIsLoading reset'
    );
    changed = true;
  }

  if (
    content.includes(
      `    val launched = appLoader.launch(createAppIntent())
    if (launched) {
      lifecycle.removeListener(listener)
    }
    return launched`
    )
  ) {
    content = replaceOnce(
      content,
      `    val launched = appLoader.launch(createAppIntent())
    if (launched) {
      lifecycle.removeListener(listener)
    }
    return launched`,
      `    return try {
      appLoader.launch(createAppIntent())
    } finally {
      lifecycle.removeListener(listener)
    }`,
      'DevLauncherController.launchAppLoader finally cleanup'
    );
    changed = true;
  }

  if (
    content.includes(
      `    try {
      ensureHostWasCleared(appHost, activityToBeInvalidated = mainActivity)

      val appIntent = createAppIntent()`
    )
  ) {
    content = replaceOnce(
      content,
      `    try {
      ensureHostWasCleared(appHost, activityToBeInvalidated = mainActivity)

      val appIntent = createAppIntent()`,
      `    try {
      ensureHostWasClearedAsync(appHost, activityToBeInvalidated = mainActivity)

      val appIntent = createAppIntent()`,
      'DevLauncherController.loadEmbeddedBundle async host clear'
    );
    changed = true;
  }

  if (
    content.includes(
      `      if (appLoader.launch(appIntent)) {
        latestLoadedApp = null
        lifecycle.removeListener(appLoaderListener)
      } else {
        mode = Mode.LAUNCHER
      }`
    )
  ) {
    content = replaceOnce(
      content,
      `      if (appLoader.launch(appIntent)) {
        latestLoadedApp = null
        lifecycle.removeListener(appLoaderListener)
      } else {
        mode = Mode.LAUNCHER
      }`,
      `      val launched = try {
        appLoader.launch(appIntent)
      } finally {
        lifecycle.removeListener(appLoaderListener)
      }
      if (launched) {
        latestLoadedApp = null
      } else {
        mode = Mode.LAUNCHER
      }`,
      'DevLauncherController.loadEmbeddedBundle finally cleanup'
    );
    changed = true;
  }

  if (!content.includes('private suspend fun ensureHostWasClearedAsync(')) {
    content = replaceOnce(
      content,
      `  private fun ensureHostWasCleared(host: ReactHost, activityToBeInvalidated: ReactActivity? = null) {
    if (host.currentReactContext?.hasActiveReactInstance() == true) {
      runBlockingOnMainThread {
        networkInterceptor?.close()
        networkInterceptor = null
        clearHost(host, activityToBeInvalidated)
      }
    }
  }`,
      `  private suspend fun ensureHostWasClearedAsync(host: ReactHost, activityToBeInvalidated: ReactActivity? = null) {
    if (host.currentReactContext != null) {
      withTimeoutOrNull(5_000L) {
        suspendCancellableCoroutine<Unit> { continuation ->
          runBlockingOnMainThread {
            networkInterceptor?.close()
            networkInterceptor = null
            host.destroy("DevLauncher reloading app", null) { _ ->
              if (continuation.isActive) {
                continuation.resume(Unit)
              }
            }
            activityToBeInvalidated?.let {
              invalidateActivity(it)
            }
          }
        }
      }
    }
  }

  private fun ensureHostWasCleared(host: ReactHost, activityToBeInvalidated: ReactActivity? = null) {
    if (host.currentReactContext != null) {
      runBlockingOnMainThread {
        networkInterceptor?.close()
        networkInterceptor = null
        clearHost(host, activityToBeInvalidated)
      }
    }
  }`,
      'DevLauncherController.ensureHostWasClearedAsync'
    );
    changed = true;
  }

  return { content: changed ? content : source, changed };
}

export function patchExpoDevLauncher(packageDir = DEFAULT_DEV_LAUNCHER_DIR) {
  if (!existsSync(packageDir)) {
    return { status: 'skipped', reason: 'expo-dev-launcher is not installed', updatedFiles: [] };
  }

  const baseDir = join(packageDir, 'android', 'src', 'debug', 'java', 'expo', 'modules', 'devlauncher');
  const targets = [
    {
      relativePath: join('launcher', 'DevLauncherControllerInterface.kt'),
      patcher: patchControllerInterface,
    },
    {
      relativePath: join('react', 'DevLauncherBridgelessDevSupportManager.kt'),
      patcher: patchDevSupportManager,
    },
    {
      relativePath: 'DevLauncherController.kt',
      patcher: patchController,
    },
  ];

  const pendingWrites = [];

  for (const target of targets) {
    const filePath = join(baseDir, target.relativePath);
    if (!existsSync(filePath)) {
      return {
        status: 'skipped',
        reason: `Expected Android debug source not found: ${target.relativePath}`,
        updatedFiles: [],
      };
    }

    const original = readFileSync(filePath, 'utf8');
    const result = target.patcher(original);
    if (result.changed) {
      pendingWrites.push({
        filePath,
        relativePath: target.relativePath,
        content: result.content,
      });
    }
  }

  for (const entry of pendingWrites) {
    writeFileSync(entry.filePath, entry.content, 'utf8');
  }

  const updatedFiles = pendingWrites.map((entry) => entry.relativePath);

  return {
    status: updatedFiles.length > 0 ? 'patched' : 'already-patched',
    updatedFiles,
  };
}

const isDirectExecution =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isDirectExecution) {
  try {
    const result = patchExpoDevLauncher();
    if (result.status === 'patched') {
      console.log(
        `[patch-expo-dev-launcher] Applied Android reload-race fix to ${result.updatedFiles.length} file(s).`
      );
    } else if (result.status === 'already-patched') {
      console.log('[patch-expo-dev-launcher] Android reload-race fix already applied.');
    } else {
      console.log(`[patch-expo-dev-launcher] Skipped: ${result.reason}`);
    }
  } catch (error) {
    console.warn(
      `[patch-expo-dev-launcher] Skipped patching because upstream source changed: ${
        error instanceof Error ? error.message : String(error)
      }`
    );
  }
}
