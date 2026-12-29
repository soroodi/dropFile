#!/usr/bin/env node
'use strict';

const { spawn } = require('child_process');
const { createServer } = require('./src/app');
const network = require('./src/network');
const { t, consoleLang } = require('./src/messages');

const LANG = consoleLang();
const msg = (key, params) => t(LANG, key, params);

/** Opens the default browser once the server is ready. Never fatal. */
function openBrowser(url) {
  try {
    let command;
    let args;
    if (process.platform === 'win32') {
      command = 'cmd';
      args = ['/c', 'start', '', url];
    } else if (process.platform === 'darwin') {
      command = 'open';
      args = [url];
    } else {
      command = 'xdg-open';
      args = [url];
    }
    const child = spawn(command, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // Opening the browser is only a convenience.
  }
}

async function main() {
  let instance;
  try {
    instance = await createServer();
  } catch (error) {
    if (error && error.code === 'EADDRINUSE') {
      console.error(`\n${msg('console.portInUse', { port: String(process.env.PORT || 3000) })}`);
      console.error(`${msg('console.portHint')}\n`);
    } else {
      console.error('\ndropFile could not start:', error);
    }
    process.exit(1);
  }

  const { config, port } = instance;
  console.log(`\n  ${msg('console.title')}`);
  console.log('  ─────────────────────────────────────────');
  console.log(`  ${msg('console.localUrl', { port: String(port) })}`);

  if (config.publicUrl) {
    console.log(`  ${msg('console.publicUrl', { url: config.publicUrl })}`);
  } else {
    const addresses = await network.getAddresses(port);
    if (addresses.length) {
      console.log(`  ${msg('console.lanIntro')}`);
      for (const item of addresses) {
        const tag = item.recommended
          ? `  ${msg('console.recommended')}`
          : item.virtual
            ? `  ${msg('console.virtual')}`
            : '';
        console.log(`    ${item.url}  [${item.name}]${tag}`);
      }
    } else {
      console.log(`  ${msg('console.noLan')}`);
    }
  }

  console.log(`\n  ${msg('console.tip1')}`);
  console.log(`  ${msg('console.tip2')}`);
  console.log(`  ${msg('console.tip3')}\n`);

  // `node server.js --open` (used by the launchers) also opens the browser.
  if (process.argv.includes('--open') || process.env.OPEN_BROWSER === '1') {
    openBrowser(`http://localhost:${port}`);
  }

  let shuttingDown = false;
  const shutdown = async (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`\n${msg('console.stopping', { signal })}`);
    try {
      await instance.close();
    } catch (error) {
      console.error(`${msg('console.shutdownError')} ${error.message}`);
    }
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
