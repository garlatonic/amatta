import type { DesktopState, EditCommand, NotificationSettings, OpenSession, ProjectSetupCommands, Session, SessionIdentity, ThemePreference, WidgetAppearance, WidgetState } from './types';

declare global {
  interface Window {
    readonly amatta: {
      runTitleBarCommand(command: EditCommand | 'close' | 'quit' | 'help'): Promise<void>;
      onDashboardVisibility(listener: (visible: boolean) => void): () => void;
      readState(): Promise<DesktopState>;
      readProjectSetup(): Promise<ProjectSetupCommands>;
      readSessionDetail(identity: SessionIdentity, runId: string | null): Promise<Session | null>;
      focusTerminal(identity: SessionIdentity, runId: string): Promise<'focused' | 'not-found' | 'ambiguous' | 'blocked' | 'busy' | 'unavailable'>;
      readSettings(): Promise<NotificationSettings>;
      readLoginStart(): Promise<boolean>;
      writeLoginStart(enabled: boolean): Promise<boolean>;
      readTheme(): Promise<ThemePreference>;
      writeTheme(value: ThemePreference): Promise<ThemePreference>;
      writeSettings(settings: Partial<NotificationSettings>): Promise<NotificationSettings>;
      readWidgetAppearance(): Promise<WidgetAppearance>;
      showWidgetOnPrimary(): Promise<void>;
      copyCharacterPrompt(prompt: string): Promise<void>;
      writeWidgetAppearance(changes: Partial<WidgetAppearance>): Promise<WidgetAppearance>;
      onSettingsChanged(listener: (value: NotificationSettings) => void): () => void;
      takeOpenSession(): Promise<OpenSession | null>;
      ackOpenSession(id: number): Promise<void>;
      acknowledgeWidgetReminder(identity: SessionIdentity, ids: number[]): Promise<boolean>;
      onOpenSession(listener: (request: OpenSession) => void): () => void;
      copyProjectPath(identity: [toolId: string, sessionNamespace: string, nativeSessionId: string]): Promise<boolean>;
    };
    readonly amattaWidget: {
      setDragPhase(phase: 'start' | 'move' | 'end', grabPoint?: { x: number; y: number }): Promise<void>;
      readState(): Promise<WidgetState>;
      onStateChanged(listener: (state: WidgetState) => void): () => void;
      openSession(identity: SessionIdentity | null): Promise<boolean>;
    };
  }
}
