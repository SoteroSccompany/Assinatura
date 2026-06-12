import { formatDate } from '../api.js';

const EVENT_LABELS = {
  DOCUMENT_CREATED: 'Documento criado',
  SIGNER_ADDED: 'Signatário adicionado',
  EMAIL_QUEUED: 'E-mail enfileirado',
  EMAIL_SENT: 'E-mail enviado',
  EMAIL_FAILED: 'Falha no envio de e-mail',
  SIGN_PAGE_VIEWED: 'Página de assinatura visualizada',
  DOCUMENT_FILE_VIEWED: 'Documento visualizado',
  SIGNED_DOCUMENT_DOWNLOADED: 'Documento assinado baixado',
  DOCUMENT_SIGNED: 'Documento assinado',
  DOCUMENT_DECLINED: 'Assinatura recusada',
  DOCUMENT_COMPLETED: 'Documento concluído (todas as assinaturas)',
  DOCUMENT_CANCELLED: 'Documento cancelado',
  REMINDER_SENT: 'Lembrete enviado',
  VERIFICATION_CHECKED: 'Autenticidade verificada',
};

const EVENT_CLASSES = {
  DOCUMENT_SIGNED: 'dot-success',
  DOCUMENT_COMPLETED: 'dot-success',
  DOCUMENT_DECLINED: 'dot-danger',
  DOCUMENT_CANCELLED: 'dot-danger',
  EMAIL_FAILED: 'dot-danger',
};

export default function AuditTimeline({ events }) {
  if (!events || events.length === 0) {
    return <p className="empty-text">Nenhum evento registrado ainda.</p>;
  }
  return (
    <ul className="timeline">
      {events.map((ev) => {
        const who = ev.signer_name || ev.user_name;
        return (
          <li key={ev.id} className="timeline-item">
            <span className={`timeline-dot ${EVENT_CLASSES[ev.event] || ''}`} />
            <div className="timeline-body">
              <div className="timeline-title">
                {EVENT_LABELS[ev.event] || ev.event}
                {who ? <span className="timeline-who"> — {who}</span> : null}
              </div>
              <div className="timeline-meta">
                <span>{formatDate(ev.created_at)}</span>
                {ev.ip ? <span>IP: {ev.ip}</span> : null}
              </div>
              {ev.user_agent ? <div className="timeline-ua">{ev.user_agent}</div> : null}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
