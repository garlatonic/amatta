import { widgetBounds } from './desktop-native.mjs';

export function validWidgetPosition(position) {
  return position != null && Number.isSafeInteger(position.displayId) &&
    Number.isSafeInteger(position.x) && position.x >= 0 &&
    Number.isSafeInteger(position.y) && position.y >= 0;
}

function boundedPosition(area, mode, left, top) {
  const { width, height } = widgetBounds(area, mode);
  return {
    x: Math.min(Math.max(area.x, Math.round(left)), area.x + area.width - width),
    y: Math.min(Math.max(area.y, Math.round(top)), area.y + area.height - height),
    width, height,
  };
}

export function restoreWidgetBounds(screen, mode, position) {
  if (!validWidgetPosition(position)) return widgetBounds(screen.getPrimaryDisplay().workArea, mode);
  const display = screen.getAllDisplays().find(display => display.id === position.displayId) ?? screen.getPrimaryDisplay();
  const area = display.workArea;
  return boundedPosition(area, mode, area.x + position.x, area.y + position.y);
}

// Electron's cursor and work areas are both measured in desktop DIP, including
// monitors to the left of the primary display and monitors with a different DPI.
export function dragWidgetBounds(screen, mode, cursor, offset) {
  const area = screen.getDisplayNearestPoint(cursor).workArea;
  return boundedPosition(area, mode, cursor.x - offset.x, cursor.y - offset.y);
}

export function widgetPositionForBounds(screen, bounds) {
  const display = screen.getDisplayMatching(bounds);
  return {
    displayId: display.id,
    x: Math.max(0, bounds.x - display.workArea.x),
    y: Math.max(0, bounds.y - display.workArea.y),
  };
}
