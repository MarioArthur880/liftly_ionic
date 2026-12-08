import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { BehaviorSubject, Observable, Subject, firstValueFrom, from } from 'rxjs';
import { environment } from '../../environments/environment';
import { MensagemModel } from '../model/mensagem.model';
import { AuthService } from './auth.service';
import { ApiErrorNotificationService } from './api-error-notification.service';

export type ChatEstado = 'conectando' | 'conectado' | 'desconectado';

interface EnvioPendente {
  resolve: (mensagem: MensagemModel) => void;
  reject: (erro: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

const CODIGO_NAO_AUTORIZADO = 4401;
const INTERVALO_PING_MS = 25_000;
const TEMPO_PONG_MS = 10_000;
const TEMPO_ACK_MS = 12_000;
const ESPERA_MAXIMA_MS = 15_000;

@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly http = inject(HttpClient);
  private readonly authService = inject(AuthService);
  private readonly erros = inject(ApiErrorNotificationService);
  private readonly apiUrl = `${environment.apiUrl}/grupos`;

  private readonly estadoSubject = new BehaviorSubject<ChatEstado>('desconectado');
  private readonly mensagensSubject = new Subject<MensagemModel>();
  private readonly reconectadoSubject = new Subject<void>();

  readonly estado$ = this.estadoSubject.asObservable();

  readonly mensagens$ = this.mensagensSubject.asObservable();

  readonly reconectado$ = this.reconectadoSubject.asObservable();

  private socket: WebSocket | null = null;
  private autenticado = false;
  private grupoAtivo: string | null = null;
  private desejaConectado = false;
  private jaConectouUmaVez = false;
  private tentativas = 0;
  private temporizadorReconexao: ReturnType<typeof setTimeout> | null = null;
  private temporizadorPing: ReturnType<typeof setInterval> | null = null;
  private temporizadorPong: ReturnType<typeof setTimeout> | null = null;
  private readonly pendentes = new Map<string, EnvioPendente>();

  constructor() {
    if (typeof document !== 'undefined') {

      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') this.reconectarAgora();
      });
      window.addEventListener('online', () => this.reconectarAgora());
    }
  }

  listar(grupoId: string): Observable<MensagemModel[]> {
    return this.http.get<MensagemModel[]>(`${this.apiUrl}/${grupoId}/mensagens`);
  }

  entrar(grupoId: string): void {
    if (this.grupoAtivo && this.grupoAtivo !== grupoId) this.enviarJson({ type: 'leave', grupoId: this.grupoAtivo });
    this.grupoAtivo = grupoId;
    this.desejaConectado = true;
    if (this.socket && this.autenticado) this.enviarJson({ type: 'join', grupoId });
    else this.conectar();
  }

  sair(): void {
    if (this.grupoAtivo) this.enviarJson({ type: 'leave', grupoId: this.grupoAtivo });
    this.grupoAtivo = null;
    this.desejaConectado = false;
    this.jaConectouUmaVez = false;
    this.encerrarSocket(1000);
    this.cancelarReconexao();
    this.estadoSubject.next('desconectado');
  }

  enviar(grupoId: string, texto: string, imagem: string | null, chave: string): Observable<MensagemModel> {
    return from(this.enviarAsync(grupoId, texto, imagem, chave));
  }

  private async enviarAsync(grupoId: string, texto: string, imagem: string | null, chave: string): Promise<MensagemModel> {
    if (this.socket?.readyState === WebSocket.OPEN && this.autenticado) {
      try {
        return await this.enviarPorSocket(grupoId, texto, imagem, chave);
      } catch (erro) {
        if (!(erro instanceof ErroDeTransporte)) throw erro;

      }
    }
    return firstValueFrom(this.enviarPorHttp(grupoId, texto, imagem, chave));
  }

  private enviarPorHttp(grupoId: string, texto: string, imagem: string | null, chave: string): Observable<MensagemModel> {
    return this.http.post<MensagemModel>(`${this.apiUrl}/${grupoId}/mensagens`, { texto, imagem },
      { headers: { 'Idempotency-Key': chave } });
  }

  private enviarPorSocket(grupoId: string, texto: string, imagem: string | null, chave: string): Promise<MensagemModel> {
    return new Promise<MensagemModel>((resolve, reject) => {
      const anterior = this.pendentes.get(chave);
      if (anterior) clearTimeout(anterior.timer);
      const timer = setTimeout(() => {
        this.pendentes.delete(chave);
        reject(new ErroDeTransporte());
      }, TEMPO_ACK_MS);
      this.pendentes.set(chave, { resolve, reject, timer });
      if (!this.enviarJson({ type: 'send', grupoId, texto, imagem, chave })) {
        clearTimeout(timer);
        this.pendentes.delete(chave);
        reject(new ErroDeTransporte());
      }
    });
  }

  private conectar(): void {
    if (!this.desejaConectado) return;
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) return;
    const token = this.authService.obterToken();
    if (!token) { this.estadoSubject.next('desconectado'); return; }

    this.cancelarReconexao();
    this.estadoSubject.next('conectando');
    let socket: WebSocket;
    try {
      socket = new WebSocket(environment.wsUrl);
    } catch {
      this.agendarReconexao();
      return;
    }
    this.socket = socket;
    this.autenticado = false;

    socket.onopen = () => this.enviarJson({ type: 'auth', token });
    socket.onmessage = evento => this.aoReceber(evento.data);
    socket.onerror = () => { };
    socket.onclose = evento => {
      if (this.socket !== socket) return;
      this.socket = null;
      this.autenticado = false;
      this.pararPing();
      this.falharPendentes();
      this.estadoSubject.next('desconectado');
      if (evento.code === CODIGO_NAO_AUTORIZADO) {
        this.desejaConectado = false;
        return;
      }
      if (this.desejaConectado) this.agendarReconexao();
    };
  }

  private aoReceber(dados: unknown): void {
    if (typeof dados !== 'string') return;
    let evento: any;
    try { evento = JSON.parse(dados); } catch { return; }

    switch (evento?.type) {
      case 'auth_ok':
        this.autenticado = true;
        this.tentativas = 0;
        this.iniciarPing();
        if (this.grupoAtivo) this.enviarJson({ type: 'join', grupoId: this.grupoAtivo });
        break;
      case 'joined': {
        this.estadoSubject.next('conectado');
        if (this.jaConectouUmaVez) this.reconectadoSubject.next();
        this.jaConectouUmaVez = true;
        break;
      }
      case 'message':
        if (evento.mensagem) this.mensagensSubject.next(evento.mensagem as MensagemModel);
        break;
      case 'ack': {
        const pendente = this.pendentes.get(evento.chave);
        if (pendente) {
          clearTimeout(pendente.timer);
          this.pendentes.delete(evento.chave);
          pendente.resolve(evento.mensagem as MensagemModel);
        }
        break;
      }
      case 'error': {
        const mensagem = typeof evento.message === 'string' ? evento.message : 'Não foi possível concluir a operação.';
        const pendente = evento.chave ? this.pendentes.get(evento.chave) : undefined;
        if (pendente) {
          clearTimeout(pendente.timer);
          this.pendentes.delete(evento.chave);
          pendente.reject(new Error(mensagem));
        }
        if (evento.code !== 'UNAUTHORIZED') void this.erros.show(mensagem);
        break;
      }
      case 'pong':
        if (this.temporizadorPong) { clearTimeout(this.temporizadorPong); this.temporizadorPong = null; }
        break;
    }
  }

  private enviarJson(payload: object): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false;
    this.socket.send(JSON.stringify(payload));
    return true;
  }

  private falharPendentes(): void {

    for (const pendente of this.pendentes.values()) {
      clearTimeout(pendente.timer);
      pendente.reject(new ErroDeTransporte());
    }
    this.pendentes.clear();
  }

  private agendarReconexao(): void {
    if (this.temporizadorReconexao || !this.desejaConectado) return;
    const base = Math.min(ESPERA_MAXIMA_MS, 1000 * 2 ** this.tentativas);
    const espera = base / 2 + Math.random() * (base / 2);
    this.tentativas++;
    this.temporizadorReconexao = setTimeout(() => {
      this.temporizadorReconexao = null;
      this.conectar();
    }, espera);
  }

  private cancelarReconexao(): void {
    if (this.temporizadorReconexao) clearTimeout(this.temporizadorReconexao);
    this.temporizadorReconexao = null;
  }

  private reconectarAgora(): void {
    if (!this.desejaConectado) return;
    if (this.socket?.readyState === WebSocket.OPEN) return;
    this.cancelarReconexao();
    this.tentativas = 0;
    this.conectar();
  }

  private iniciarPing(): void {
    this.pararPing();
    this.temporizadorPing = setInterval(() => {
      if (!this.enviarJson({ type: 'ping' })) return;
      this.temporizadorPong = setTimeout(() => this.socket?.close(), TEMPO_PONG_MS);
    }, INTERVALO_PING_MS);
  }

  private pararPing(): void {
    if (this.temporizadorPing) clearInterval(this.temporizadorPing);
    if (this.temporizadorPong) clearTimeout(this.temporizadorPong);
    this.temporizadorPing = null;
    this.temporizadorPong = null;
  }

  private encerrarSocket(codigo: number): void {
    const socket = this.socket;
    this.socket = null;
    this.autenticado = false;
    this.pararPing();
    this.falharPendentes();
    if (socket) {
      socket.onclose = null;
      try { socket.close(codigo); } catch { }
    }
  }
}

class ErroDeTransporte extends Error {
  constructor() { super('Sem confirmação do chat em tempo real.'); }
}
