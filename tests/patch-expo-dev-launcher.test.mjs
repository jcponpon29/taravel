import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';

import {
  patchController,
  patchControllerInterface,
  patchDevSupportManager,
  patchExpoDevLauncher,
} from '../scripts/patch-expo-dev-launcher.mjs';

const SAMPLE_INTERFACE = `package expo.modules.devlauncher.launcher

interface DevLauncherControllerInterface :
  UpdatesInterfaceCallbacks {
  val manifest: Manifest?
  val manifestURL: Uri?
  val mode: DevLauncherController.Mode
  val appHost: ReactHost
}
`;

const SAMPLE_SUPPORT_MANAGER = `package expo.modules.devlauncher.react

class DevLauncherBridgelessDevSupportManager {
  private val controller get() = DevLauncherController.nullableInstance

  @get:JvmName("getjSBundleURLForRemoteDebugging")
  override val jSBundleURLForRemoteDebugging: String? = null

  override fun showNewJavaError(message: String?, e: Throwable) {
  }
}
`;

const SAMPLE_CONTROLLER = `package expo.modules.devlauncher

import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch

class DevLauncherController {
  private var appIsLoading = false

  private val _isLoadingToBundler = mutableStateOf(false)

  override suspend fun loadApp(url: Uri, projectUrl: Uri?, mainActivity: ReactActivity?) {
    try {
      ensureHostWasCleared(appHost, activityToBeInvalidated = mainActivity)
      (updatesInterface as UpdatesDevLauncherInterface?)?.reset()

      if (launchAppLoader(result.appLoader)) {
        latestLoadedApp = result.resolvedUrl
        result.devLauncherUrl?.let { devLauncherUrl ->
          recentlyOpedAppsRegistry.appWasOpened(devLauncherUrl.url.toString(), devLauncherUrl.queryParams, manifest)
        }
      } else {
        // The app couldn't be loaded. For now, we just return to the launcher.
        mode = Mode.LAUNCHER
      }
    } catch (e: Exception) {
      throw e
    }
  }

  private suspend fun launchAppLoader(appLoader: DevLauncherAppLoader): Boolean {
    val listener = appLoader.createOnDelegateWillBeCreatedListener()
    lifecycle.addListener(listener)
    mode = Mode.APP
    _isLoadingToBundler.value = false

    val launched = appLoader.launch(createAppIntent())
    if (launched) {
      lifecycle.removeListener(listener)
    }
    return launched
  }

  suspend fun loadEmbeddedBundle(mainActivity: ReactActivity? = null) {
    try {
      ensureHostWasCleared(appHost, activityToBeInvalidated = mainActivity)

      val appIntent = createAppIntent()
      val appLoaderListener = appLoader.createOnDelegateWillBeCreatedListener()
      lifecycle.addListener(appLoaderListener)
      mode = Mode.APP

      if (appLoader.launch(appIntent)) {
        latestLoadedApp = null
        lifecycle.removeListener(appLoaderListener)
      } else {
        mode = Mode.LAUNCHER
      }
    } catch (e: Exception) {
      throw e
    }
  }

  private fun ensureHostWasCleared(host: ReactHost, activityToBeInvalidated: ReactActivity? = null) {
    if (host.currentReactContext?.hasActiveReactInstance() == true) {
      runBlockingOnMainThread {
        networkInterceptor?.close()
        networkInterceptor = null
        clearHost(host, activityToBeInvalidated)
      }
    }
  }
}
`;

function createFixturePackage(controllerSource = SAMPLE_CONTROLLER) {
  const root = mkdtempSync(join(tmpdir(), 'taravel-dev-launcher-patch-'));
  const baseDir = join(
    root,
    'android',
    'src',
    'debug',
    'java',
    'expo',
    'modules',
    'devlauncher'
  );
  mkdirSync(join(baseDir, 'launcher'), { recursive: true });
  mkdirSync(join(baseDir, 'react'), { recursive: true });

  writeFileSync(
    join(baseDir, 'launcher', 'DevLauncherControllerInterface.kt'),
    SAMPLE_INTERFACE,
    'utf8'
  );
  writeFileSync(
    join(baseDir, 'react', 'DevLauncherBridgelessDevSupportManager.kt'),
    SAMPLE_SUPPORT_MANAGER,
    'utf8'
  );
  writeFileSync(join(baseDir, 'DevLauncherController.kt'), controllerSource, 'utf8');

  return { root, baseDir };
}

describe('patch-expo-dev-launcher', () => {
  it('patches all three Android debug files and is idempotent on subsequent runs', () => {
    const { root, baseDir } = createFixturePackage();
    try {
      const firstRun = patchExpoDevLauncher(root);
      assert.equal(firstRun.status, 'patched');
      assert.equal(firstRun.updatedFiles.length, 3);

      const iface = readFileSync(
        join(baseDir, 'launcher', 'DevLauncherControllerInterface.kt'),
        'utf8'
      );
      const support = readFileSync(
        join(baseDir, 'react', 'DevLauncherBridgelessDevSupportManager.kt'),
        'utf8'
      );
      const controller = readFileSync(join(baseDir, 'DevLauncherController.kt'), 'utf8');

      assert.equal(iface.includes('val isLoadingApp: Boolean'), true);
      assert.equal(support.includes('override fun handleReloadJS()'), true);
      assert.equal(support.includes('if (controller?.isLoadingApp == true)'), true);
      assert.equal(controller.includes('override val isLoadingApp: Boolean'), true);
      assert.equal(controller.includes('ensureHostWasClearedAsync(appHost'), true);
      assert.equal(controller.includes('host.destroy("DevLauncher reloading app", null)'), true);
      assert.equal(controller.includes('lifecycle.removeListener(listener)'), true);
      assert.equal(controller.includes('lifecycle.removeListener(appLoaderListener)'), true);

      const secondRun = patchExpoDevLauncher(root);
      assert.equal(secondRun.status, 'already-patched');
      assert.deepEqual(secondRun.updatedFiles, []);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('stays atomic and writes nothing if one target file does not match', () => {
    const { root, baseDir } = createFixturePackage('package expo.modules.devlauncher\nclass Changed {}\n');
    try {
      assert.throws(() => patchExpoDevLauncher(root));

      // First two files must remain untouched because patching is atomic.
      const iface = readFileSync(
        join(baseDir, 'launcher', 'DevLauncherControllerInterface.kt'),
        'utf8'
      );
      const support = readFileSync(
        join(baseDir, 'react', 'DevLauncherBridgelessDevSupportManager.kt'),
        'utf8'
      );
      assert.equal(iface, SAMPLE_INTERFACE);
      assert.equal(support, SAMPLE_SUPPORT_MANAGER);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('skips gracefully when expo-dev-launcher is not installed', () => {
    const result = patchExpoDevLauncher(join(tmpdir(), 'non-existent-dev-launcher-dir-9999'));
    assert.equal(result.status, 'skipped');
    assert.deepEqual(result.updatedFiles, []);
  });

  it('handles CRLF inputs without corrupting Kotlin syntax', () => {
    const crlfInterface = SAMPLE_INTERFACE.replace(/\n/g, '\r\n');
    const crlfSupport = SAMPLE_SUPPORT_MANAGER.replace(/\n/g, '\r\n');
    const crlfController = SAMPLE_CONTROLLER.replace(/\n/g, '\r\n');

    assert.equal(patchControllerInterface(crlfInterface).changed, true);
    assert.equal(patchDevSupportManager(crlfSupport).changed, true);
    assert.equal(patchController(crlfController).changed, true);
  });
});
