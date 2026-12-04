import { Injectable, inject } from '@angular/core';
import { Router } from '@angular/router';
import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';

const ATIVA_KEY = 'liftly_lembrete_ativo';
const NOME_KEY = 'liftly_lembrete_nome';
const NOTIFICACAO_ID = 24;
const CANAL_ID = 'lembrete-treino';
const HORAS_SEM_ENTRAR = 24;

@Injectable({ providedIn: 'root' })
export class NotificacaoService {
  private readonly router = inject(Router);
  private iniciado = false;

  iniciar(): void {
    if (this.iniciado || !Capacitor.isNativePlatform()) return;
    this.iniciado = true;

    void this.criarCanal();
    void App.addListener('appStateChange', () => void this.reagendar());
    void LocalNotifications.addListener('localNotificationActionPerformed', () => {
      void this.router.navigateByUrl('/tabs/dashboard');
    });
    void this.reagendar();
  }

  async ativar(nome: string): Promise<void> {
    try {
      localStorage.setItem(ATIVA_KEY, '1');
      localStorage.setItem(NOME_KEY, (nome || '').trim().split(/\s+/)[0] || '');
    } catch {  }
    if (!Capacitor.isNativePlatform()) return;
    try {
      const permissao = await LocalNotifications.checkPermissions();
      if (permissao.display === 'prompt' || permissao.display === 'prompt-with-rationale') {
        await LocalNotifications.requestPermissions();
      }
    } catch { }
    await this.reagendar();
  }

  async desativar(): Promise<void> {
    try {
      localStorage.removeItem(ATIVA_KEY);
      localStorage.removeItem(NOME_KEY);
    } catch {  }
    if (!Capacitor.isNativePlatform()) return;
    try { await LocalNotifications.cancel({ notifications: [{ id: NOTIFICACAO_ID }] }); } catch { /* nada a cancelar */ }
  }

  private async reagendar(): Promise<void> {
    if (!Capacitor.isNativePlatform()) return;
    try {
      if (localStorage.getItem(ATIVA_KEY) !== '1') return;
      const permissao = await LocalNotifications.checkPermissions();
      if (permissao.display !== 'granted') return;

      const nome = localStorage.getItem(NOME_KEY) || '';
      const quando = new Date(Date.now() + HORAS_SEM_ENTRAR * 60 * 60 * 1000);
      await LocalNotifications.cancel({ notifications: [{ id: NOTIFICACAO_ID }] });
      await LocalNotifications.schedule({
        notifications: [{
          id: NOTIFICACAO_ID,
          channelId: CANAL_ID,
          title: 'Hora de treinar',
          body: nome
            ? `${nome}, você não treina há 24 horas.`
            : 'Você não treina há 24 horas.',
          schedule: { at: quando, allowWhileIdle: true }
        }]
      });
    } catch { }
  }

  private async criarCanal(): Promise<void> {
    if (Capacitor.getPlatform() !== 'android') return;
    try {
      await LocalNotifications.createChannel({
        id: CANAL_ID,
        name: 'Lembrete de treino',
        description: 'Avisa quando você passa 24 horas sem entrar no app',
        importance: 4
      });
    } catch {  }
  }
}
