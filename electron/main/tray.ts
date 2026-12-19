import path from 'node:path';
import { Menu, Tray, nativeImage } from 'electron';
import type { NavRouteId } from '../../src/types/oracle';
import type { WindowController } from './window';

export function createSystemTray(options: {
  windowController: WindowController;
  iconPath: string;
  onExit: () => void;
  getQuickStatus: () => string;
}): Tray {
  const rawIcon = nativeImage.createFromPath(path.resolve(options.iconPath));
  const trayIcon = rawIcon.isEmpty() ? nativeImage.createEmpty() : rawIcon.resize({ width: 16, height: 16 });
  const tray = new Tray(trayIcon);

  tray.setToolTip('ORACLE — Personal PC Command Centre');

  const navigate = (route: NavRouteId) => {
    options.windowController.showAndFocus();
    options.windowController.window.webContents.send('oracle:navigate', route);
  };

  const buildMenu = () =>
    Menu.buildFromTemplate([
      {
        label: 'Open ORACLE',
        click: () => options.windowController.showAndFocus(),
      },
      {
        label: 'Show Overview',
        click: () => navigate('overview'),
      },
      {
        label: options.getQuickStatus(),
        enabled: false,
      },
      { type: 'separator' },
      {
        label: 'Settings',
        click: () => navigate('settings'),
      },
      { type: 'separator' },
      {
        label: 'Exit ORACLE',
        click: () => options.onExit(),
      },
    ]);

  tray.setContextMenu(buildMenu());

  tray.on('click', () => {
    options.windowController.showAndFocus();
  });

  tray.on('right-click', () => {
    tray.setContextMenu(buildMenu());
  });

  return tray;
}
