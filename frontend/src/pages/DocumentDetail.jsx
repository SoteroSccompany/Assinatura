import { useEffect, useState, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api, formatDate } from '../api.js';
import StatusBadge from '../components/StatusBadge.jsx';
import AuditTimeline from '../components/AuditTimeline.jsx';

export default function DocumentDetail() {
  const { id } = useParams();
  const [doc, setDoc] = useState(null);
  const [signers, setSigners] = useState([]);
  const [events, setEvents] = useState([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    try {
      const [detail, audit] = await Promise.all([
        api(`/documents/${id}`),
        api(`/documents/${id}/audit`),
      ]);
      setDoc(detail.document);
      setSigners(detail.signers);
      setEvents(audit.events);
    } catch (err) {
      setError(err.message);
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const copyLink = async (url) => {
    try {
      await navigator.clipboard.writeText(url);
      setNotice('Link de assinatura copiado para a área de transferência');
      setTimeout(() => setNotice(''), 4000);
    } catch {
      setNotice(`Link: ${url}`);
    }
  };

  const remind = async (signerId) => {
    try {
      await api(`/documents/${id}/signers/${signerId}/remind`, { method: 'POST' });
      setNotice('Lembrete enviado');
      setTimeout(() => setNotice(''), 4000);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const cancelDoc = async () => {
    if (!window.confirm('Cancelar este documento? Os links de assinatura deixarão de funcionar.')) return;
    try {
      await api(`/documents/${id}/cancel`, { method: 'POST' });
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  if (error && !doc) return <div className="alert alert-error">{error}</div>;
  if (!doc) {
    return (
      <div className="center-screen">
        <div className="spinner" />
      </div>
    );
  }

  return (
    <div>
      <Link to="/" className="back-link">← Voltar aos documentos</Link>

      <div className="page-header">
        <div>
          <h1>{doc.title}</h1>
          <p className="page-subtitle">
            Criado em {formatDate(doc.createdAt)}
            {doc.completedAt ? ` · Concluído em ${formatDate(doc.completedAt)}` : ''}
          </p>
        </div>
        <div className="header-actions">
          <StatusBadge status={doc.status} />
          {doc.status === 'pending' ? (
            <button className="btn btn-danger-ghost" onClick={cancelDoc}>Cancelar documento</button>
          ) : null}
        </div>
      </div>

      {error ? <div className="alert alert-error">{error}</div> : null}
      {notice ? <div className="alert alert-success">{notice}</div> : null}

      <div className="detail-grid">
        <div className="detail-main">
          <div className="card">
            <h2>Documento</h2>
            {doc.description ? <p className="doc-description">{doc.description}</p> : null}
            <dl className="meta-list">
              <div><dt>Arquivo</dt><dd>{doc.fileName}</dd></div>
              <div><dt>Código de verificação</dt><dd><code>{doc.verificationCode}</code></dd></div>
              <div><dt>Hash SHA-256</dt><dd><code className="hash">{doc.fileHash}</code></dd></div>
            </dl>
            <div className="doc-file-actions">
              <a className="btn btn-ghost" href={`/api/documents/${doc.id}/file`} target="_blank" rel="noreferrer">
                Visualizar PDF
              </a>
              <a className="btn btn-primary" href={`/api/documents/${doc.id}/signed-file`}>
                Baixar documento assinado
              </a>
            </div>
          </div>

          <div className="card">
            <h2>Signatários</h2>
            <ul className="signer-list">
              {signers.map((s) => (
                <li key={s.id} className="signer-item">
                  <div className="signer-info">
                    <strong>{s.name}</strong>
                    <span className="signer-email">{s.email}</span>
                    {s.status === 'signed' ? (
                      <span className="signer-detail">
                        Assinou em {formatDate(s.signedAt)}
                        {s.signatureIp ? ` · IP ${s.signatureIp}` : ''}
                        {s.signatureType ? ` · ${s.signatureType === 'drawn' ? 'assinatura desenhada' : 'assinatura digitada'}` : ''}
                      </span>
                    ) : null}
                    {s.status === 'declined' ? (
                      <span className="signer-detail">
                        Recusou em {formatDate(s.declinedAt)}
                        {s.declineReason ? ` · Motivo: ${s.declineReason}` : ''}
                      </span>
                    ) : null}
                  </div>
                  <div className="signer-actions">
                    <StatusBadge status={s.status} />
                    {doc.status === 'pending' && s.status === 'pending' ? (
                      <>
                        <button className="btn btn-ghost btn-sm" onClick={() => copyLink(s.signUrl)}>Copiar link</button>
                        <button className="btn btn-ghost btn-sm" onClick={() => remind(s.id)}>Reenviar e-mail</button>
                      </>
                    ) : null}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="detail-side">
          <div className="card">
            <h2>Trilha de auditoria</h2>
            <AuditTimeline events={events} />
          </div>
        </div>
      </div>
    </div>
  );
}
