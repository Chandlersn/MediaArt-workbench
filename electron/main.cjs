const { app, BrowserWindow, Menu, shell, dialog, ipcMain } = require('electron');
const path = require('path');
const { spawn } = require('child_process');
const http = require('http');

let mainWindow;
let loadingWindow;
let pythonProcess;
let desktopInstance;
let preparing = false;
let startupProblem = '';
const STARTUP_PROBLEMS = {
    PORT: '无法监听本机 8080 端口，请先关闭已运行的工作台或其他占用该端口的程序。',
    PERMISSION: '无法读写用户数据目录，请检查目录权限和磁盘空间。',
    DATABASE: '工作台数据库无法打开或旧库校验未通过。请保留原目录并核对升级前备份。',
    RUNTIME: '程序运行组件缺失或损坏，请使用完整安装包修复安装。'
};

// 判断是否为开发模式
const isDev = !app.isPackaged;
// Vite 开发服务器端口（与 vite.config.js server.port 保持一致）
const VITE_DEV_SERVER_PORT = 3004;
// Python 后端端口
const PYTHON_SERVER_PORT = 8080;

function getServerPath() {
    return app.isPackaged
        ? path.join(process.resourcesPath, 'scripts', 'desktop.py')
        : path.join(__dirname, '..', 'server', 'main.py');
}

function getWorkHome() {
    return app.isPackaged
        ? path.join(app.getPath('appData'), 'MediaArt-workbench', 'workbench')
        : (process.env.WORKBENCH_HOME || getBasePath());
}

function getBasePath() {
    if (app.isPackaged) {
        console.log('Resources path:', process.resourcesPath);
        return process.resourcesPath;
    }
    return path.join(__dirname, '..');
}

function getWindowIcon() {
    return path.join(getBasePath(), isDev ? 'public' : 'dist', 'images', 'mediaart.png');
}

function createLoadingWindow() {
    const icon = require('electron').nativeImage.createFromPath(getWindowIcon());
    loadingWindow = new BrowserWindow({
        width: 420,
        height: 252,
        icon,
        frame: false,
        transparent: true,
        resizable: false,
        alwaysOnTop: true,
        webPreferences: {
            nodeIntegration: false,      // 禁止渲染进程访问 Node.js
            contextIsolation: true,      // 启用上下文隔离
            sandbox: true                // 启用沙箱
        }
    });

    const page = `<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8">
        <style>
            body { margin:0; display:grid; place-items:center; height:100vh; background:#151f38;
                   font:14px "Segoe UI","Microsoft YaHei",sans-serif; border-radius:18px; color:#fff; }
            main { text-align:center; }
            h2 { font-weight:600; font-size:20px; margin:12px 0 16px; }
            p { margin:13px 0 0; font-size:13px; color:#c4d2eb; }
            .track { height:4px; border-radius:8px; width:224px; background:#334367; overflow:hidden; margin:auto; }
            .track::after { content:""; display:block; width:45%; height:100%; border-radius:8px; background:#61e2d4;
                            animation:progress 1.4s ease-in-out infinite alternate; }
            @keyframes progress { to { transform:translateX(125%); } }
            @media(prefers-reduced-motion:reduce) { .track::after { animation:none; width:100%; } }
        </style></head>
        <body><main>
            <img width="68" height="68" alt="" src="${icon.toDataURL()}">
            <h2>媒体艺术智能工作台</h2>
            <div class="track"></div>
            <p id="status">正在启动本地服务…</p>
        </main></body></html>`;
    loadingWindow.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(page));

    loadingWindow.on('closed', () => {
        loadingWindow = null;
    });
}

function updateLoadingStatus(status) {
    if (loadingWindow) {
        loadingWindow.webContents.executeJavaScript(`
            document.getElementById('status').textContent = '${status}';
        `).catch(() => {});
    }
}

// The HTML entry selects a set of hashed page bundles. Older desktop versions
// may have left the unversioned root fresh in Chromium's HTTP cache.
function desktopEntryURL(version) {
    return `http://127.0.0.1:${PYTHON_SERVER_PORT}/?build=${encodeURIComponent(version)}`;
}

function createWindow() {
    mainWindow = new BrowserWindow({
        width: 1400,
        height: 900,
        minWidth: 900,
        minHeight: 620,
        title: '媒体艺术智能工作台',
        icon: getWindowIcon(),
        show: false,
        webPreferences: {
            nodeIntegration: false,      // 禁止渲染进程访问 Node.js
            contextIsolation: true,      // 启用上下文隔离
            sandbox: true,               // 启用沙箱
            webSecurity: true,           // 启用 Web 安全策略
            backgroundThrottling: false,
            preload: path.join(__dirname, 'preload.js')
        }
    });

    // 开发模式：加载 Vite 开发服务器
    // 生产模式：加载打包后的文件
    if (isDev) {
        mainWindow.loadURL(`http://localhost:${VITE_DEV_SERVER_PORT}`);
        // 开发模式下打开 DevTools
        mainWindow.webContents.openDevTools();
    } else {
        mainWindow.loadURL(desktopEntryURL(app.getVersion()));
    }

    require('./external.cjs').install({ app, ipcMain, window: mainWindow, trusted: isWorkbenchPage });
    mainWindow.once('ready-to-show', () => {
        if (loadingWindow) {
            loadingWindow.close();
        }
        mainWindow.show();
        mainWindow.focus();
    });

    mainWindow.on('closed', () => {
        mainWindow = null;
    });

    mainWindow.webContents.on('new-window', (event, url) => {
        event.preventDefault();
        shell.openExternal(url);
    });

    mainWindow.webContents.on('did-fail-load', (event, errorCode, errorDescription) => {
        if (loadingWindow) {
            loadingWindow.close();
        }
        dialog.showErrorBox('加载失败',
            '无法加载应用页面。\n\n' +
            '错误代码: ' + errorCode + '\n' +
            '错误描述: ' + errorDescription + '\n\n' +
            '请确保Python服务器已启动。'
        );
    });

    createMenu();
}

function createMenu() {
    // 隐藏菜单栏
    Menu.setApplicationMenu(null);
}

function getPythonLaunch(basePath, serverPath) {
    if (app.isPackaged && process.platform === 'win32') {
        return {
            command: path.join(basePath, 'runtime', 'python.exe'),
            args: ['-I', '-B', '-X', 'utf8', serverPath, '--legacy-root', basePath]
        };
    }
    const local = path.join(basePath, '.venv', process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
    const command = process.env.WORKBENCH_PYTHON || process.env.ACCIO_PYTHON_PATH
        || (require('fs').existsSync(local) ? local : (process.platform === 'win32' ? 'python.exe' : 'python3'));
    return { command, args: app.isPackaged ? [serverPath, '--legacy-root', basePath] : [serverPath] };
}

function startPythonServer() {
    const serverPath = getServerPath();
    const basePath = getBasePath();
    const { command: pythonCmd, args } = getPythonLaunch(basePath, serverPath);
    startupProblem = '';
    updateLoadingStatus('正在启动工作台服务…');

    // 添加 resources 目录到 Python 路径
    const pythonEnv = {
        ...process.env,
        PYTHONPATH: basePath,
        PYTHONIOENCODING: 'utf-8',
        PYTHONUTF8: '1'
    };

    if (app.isPackaged) {
        preparing = true;
        desktopInstance = require('crypto').randomUUID();
        Object.assign(pythonEnv, {
            WORKBENCH_HOME: getWorkHome(),
            WORKBENCH_DESKTOP_INSTANCE: desktopInstance,
            WORKBENCH_PORT: String(PYTHON_SERVER_PORT),
            WORKBENCH_HOST: '127.0.0.1',
            PYTHONDONTWRITEBYTECODE: '1'
        });
    }

    function failed(err) {
        console.error('Python startup failed:', err.message);
        pythonProcess = null;
        startupProblem = app.isPackaged && process.platform === 'win32'
            ? STARTUP_PROBLEMS.RUNTIME + ' (' + (err.code || 'spawn') + ')'
            : '无法启动 Python，请检查解释器路径和项目依赖。';
    }

    try {
        pythonProcess = spawn(pythonCmd, args, {
            cwd: basePath,
            env: pythonEnv,
            stdio: ['ignore', 'pipe', 'pipe'],
            detached: false,
            windowsHide: true,
            shell: false
        });
    } catch (err) {
        failed(err);
        return;
    }
    pythonProcess.on('error', failed);

    const lines = require('readline').createInterface({ input: pythonProcess.stdout });
    lines.on('line', output => {
        if (output.startsWith('WORKBENCH_ERROR:')) {
            startupProblem = STARTUP_PROBLEMS[output.slice('WORKBENCH_ERROR:'.length)] || '';
            return;
        }
        if (output === 'WORKBENCH_PREPARED') {
            preparing = false;
            return;
        }
        if (app.isPackaged && output === 'WORKBENCH_ADMIN_CREATED') {
            loadingWindow?.setAlwaysOnTop(false);
            dialog.showMessageBox({
                type: 'info', title: '首次登录',
                message: '已创建管理员 admin，请登录后修改密码。',
                detail: '初始密码保存在 ' + path.join(getWorkHome(), 'data', 'initial_password.txt')
            });
            return;
        }
        console.log('Python:', output);
    });

    pythonProcess.stderr.on('data', data => console.error('Python:', data.toString()));
    // close follows the final stdout line, including any specific startup error.
    pythonProcess.on('close', (code, signal) => {
        console.log('Python stopped:', code, signal);
        if (pythonProcess && mainWindow && app.isPackaged) {
            dialog.showErrorBox('工作台服务已停止', '请重启工作台，确认本地服务已恢复后再继续操作。');
            app.quit();
        }
        if (!startupProblem && pythonProcess) {
            startupProblem = '本地服务启动失败，退出代码 ' + (code ?? signal) + '。';
        }
        pythonProcess = null;
    });
}

function validBackend(status, instance, expected) {
    return status?.success === true && status.status === 'ok' && status.database === 'sqlite'
        && typeof status.version === 'string' && Number.isInteger(status.counts?.users)
        && (!expected || instance === expected);
}

function checkServerReady(port, expected) {
    const vite = port === VITE_DEV_SERVER_PORT;
    return new Promise((resolve) => {
        const req = http.get({
            hostname: '127.0.0.1', port, path: vite ? '/' : '/api/status', timeout: 2000
        }, (res) => {
            res.on('error', () => resolve(false));
            if (res.statusCode !== 200 || vite) {
                res.resume();
                return resolve(res.statusCode === 200 && vite);
            }
            let body = '';
            res.setEncoding('utf8');
            res.on('data', chunk => {
                body += chunk;
                if (body.length > 65536) {
                    res.destroy();
                    resolve(false);
                }
            });
            res.on('end', () => {
                try {
                    resolve(validBackend(JSON.parse(body), res.headers['x-workbench-instance'], expected));
                } catch {
                    resolve(false);
                }
            });
        });
        req.on('error', () => resolve(false));
        req.on('timeout', () => { req.destroy(); resolve(false); });
    });
}

async function waitForServer(reuse) {
    if (preparing) updateLoadingStatus('正在核对用户数据，旧库及附件较多时请耐心等待…');
    while (preparing && pythonProcess) {
        await new Promise(resolve => setTimeout(resolve, 500));
    }
    for (let i = 0; i < 200; i++) {
        if (!reuse && !pythonProcess) return false;
        if (await checkServerReady(PYTHON_SERVER_PORT, desktopInstance)
            && (!isDev || await checkServerReady(VITE_DEV_SERVER_PORT))) return true;
        updateLoadingStatus(`正在准备数据并等待服务就绪... (${i + 1}/200)`);
        await new Promise(resolve => setTimeout(resolve, 300));
    }
    return false;
}

function stopPythonServer() {
    // 多个退出事件只关闭本次应用创建的存活子进程。
    const ownedProcess = pythonProcess;
    pythonProcess = null;
    if (!ownedProcess || !ownedProcess.pid || ownedProcess.exitCode !== null || ownedProcess.signalCode !== null) {
        return;
    }
    if (process.platform === 'win32') {
        const killer = spawn('taskkill', ['/pid', String(ownedProcess.pid), '/f', '/t'], { windowsHide: true });
        killer.on('error', (err) => console.error('Failed to stop Python:', err.message));
    } else {
        ownedProcess.kill('SIGTERM');
    }
}

app.on('ready', async () => {
    if (process.platform === 'win32') app.setAppUserModelId('com.mediaart.workbench');
    createLoadingWindow();

    // 若后端已在运行（开发时手动启动），跳过 Python 启动
    const alreadyRunning = isDev && await checkServerReady(PYTHON_SERVER_PORT);
    if (!alreadyRunning) {
        startPythonServer();
    } else {
        console.log('Python server already running on port', PYTHON_SERVER_PORT);
        updateLoadingStatus('检测到已运行的服务...');
    }

    const serverReady = await waitForServer(alreadyRunning);

    if (serverReady) {
        updateLoadingStatus('服务就绪，正在加载界面...');
        createWindow();
    } else {
        if (loadingWindow) {
            loadingWindow.close();
        }
        const problem = startupProblem || '本地服务未能在规定时间内就绪，请检查 8080 端口。';
        dialog.showErrorBox('工作台未启动', problem + '\n\n数据目录 ' + getWorkHome());
        app.quit();
    }
});

app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
        stopPythonServer();
        app.quit();
    }
});

app.on('activate', () => {
    if (mainWindow === null) {
        createWindow();
    }
});

app.on('before-quit', () => {
    stopPythonServer();
});

app.on('will-quit', () => {
    stopPythonServer();
});

// Only the workbench's own top-level page can hand off data. Never accept an executable path or command from a page.
function isWorkbenchPage(event) {
    if (!mainWindow || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents ||
        !event.senderFrame || event.senderFrame !== mainWindow.webContents.mainFrame) return false;
    const origin = isDev ? 'http://localhost:' + VITE_DEV_SERVER_PORT : 'http://127.0.0.1:' + PYTHON_SERVER_PORT;
    try { return new URL(event.senderFrame.url).origin === origin; } catch { return false; }
}

// Show the active installation's command in Help without editing either client's settings.
ipcMain.handle('external-configuration', async (event, client) => {
    if (!isWorkbenchPage(event) || !['codex', 'workbuddy'].includes(client)) return '';
    const base = getBasePath();
    const script = path.join(base, 'scripts', 'connect.py');
    const { command } = getPythonLaunch(base, script);
    const run = require('node:util').promisify(require('node:child_process').execFile);
    try {
        const { stdout } = await run(command, ['-I', '-B', '-X', 'utf8', script, '--config', client],
            { windowsHide: true, shell: false, timeout: 8000, encoding: 'utf8', maxBuffer: 65536 });
        return stdout.trim();
    } catch { return ''; }
});

let printPressDiscovery;
function getDiscovery() {
    return printPressDiscovery ??= require('./printpress-discovery.cjs').createDiscovery({ app, shell });
}

ipcMain.handle('printpress-status', event => {
    if (!isWorkbenchPage(event)) return { available: false };
    return getDiscovery().status();
});

ipcMain.handle('printpress-manage', (event, action) => {
    if (!isWorkbenchPage(event)) return { error: 'denied' };
    return require('./printpress.cjs').manage({ discovery: getDiscovery(), dialog, parent: mainWindow }, action);
});

ipcMain.handle('printpress-history', (event, data) => {
    if (!isWorkbenchPage(event)) return { state: 'unavailable' };
    return require('./printpress.cjs').handoff({ discovery: getDiscovery(), shell, dialog, parent: mainWindow }, data, true);
});

ipcMain.handle('printpress-handoff', (event, data) => {
    if (!isWorkbenchPage(event)) return { state: 'unavailable' };
    return require('./printpress.cjs').handoff({ discovery: getDiscovery(), shell, dialog, parent: mainWindow }, data);
});

// IPC通信：打开文件夹选择对话框
ipcMain.handle('select-folder', async () => {
    if (!mainWindow) return { canceled: true };

    const result = await dialog.showOpenDialog(mainWindow, {
        properties: ['openDirectory'],
        title: '选择文件夹'
    });

    return result;
});

// IPC通信：使用系统默认程序打开文件
ipcMain.handle('open-external', async (event, url) => {
    if (!url) return { success: false };

    // 如果是相对路径，转换为本地文件路径
    if (url.startsWith('/resources/')) {
        const resourcePath = url.replace('/resources/', '');
        // 默认素材库和 Python 服务使用同一数据根。
        const folder = path.resolve(getWorkHome(), 'resources');
        const fullPath = path.resolve(folder, resourcePath);
        if (!fullPath.startsWith(folder + path.sep)) return { success: false };
        console.log('Opening file:', fullPath);
        shell.openPath(fullPath);
        return { success: true };
    }

    // 如果是HTTP URL，使用外部浏览器打开
    if (url.startsWith('http://') || url.startsWith('https://')) {
        shell.openExternal(url);
        return { success: true };
    }

    // 其他情况尝试作为本地路径打开
    shell.openPath(url);
    return { success: true };
});

// ========== IPC Handlers for preload.js ==========

ipcMain.handle('get-app-version', async () => {
    return app.getVersion();
});

ipcMain.handle('is-packaged', async () => {
    return app.isPackaged;
});

ipcMain.handle('resolve-path', async (event, relativePath) => {
    return path.join(getWorkHome(), relativePath);
});
