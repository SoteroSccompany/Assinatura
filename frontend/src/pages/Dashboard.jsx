import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, formatDate } from '../api.js';
import StatusBadge from '../components/StatusBadge.jsx';

export default function Dashboard() {
  const [documents, setDocuments] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/documents')
      .then((data) => setDocuments(data.documents))
      .catch((err) => setError(err.message));
  }, []);

  if (error) return <div className="alert alert-error">{error}</div>;
  if (!documents) {
    return (
      <div className="center-screen">
        <div className="spinner" />
      </div>
    );
  }

  return (
    <div>
      <div className="page-header">
        <div>
          <h1>Meus documentos</h1>
          <p className="page-subtitle">Acompanhe o status e a trilha de auditoria de cada contrato</p>
        </div>
        <Link to="/documents/new" className="btn btn-primary">+ Novo documento</Link>
      </div>

      {documents.length === 0 ? (
        <div className="card empty-card">
          <h2>Nenhum documento ainda</h2>
          <p>Envie seu primeiro contrato para assinatura.</p>
          <Link to="/documents/new" className="btn btn-primary">Enviar contrato</Link>
        </div>
      ) : (
        <div className="doc-grid">
          {documents.map((doc) => (
            <Link to={`/documents/${doc.id}`} key={doc.id} className="card doc-card">
              <div className="doc-card-top">
                <StatusBadge status={doc.status} />
                <span className="doc-date">{formatDate(doc.created_at)}</span>
              </div>
              <h3 className="doc-title">{doc.title}</h3>
              <div className="doc-progress">
                <div className="progress-bar">
                  <div
                    className="progress-fill"
                    style={{ width: `${doc.total_signers ? (Number(doc.signed_count) / Number(doc.total_signers)) * 100 : 0}%` }}
                  />
                </div>
                <span className="progress-text">
                  {Number(doc.signed_count) || 0}/{Number(doc.total_signers) || 0} assinaturas
                </span>
              </div>
              {Number(doc.declined_count) > 0 ? (
                <span className="doc-declined-note">{Number(doc.declined_count)} recusa(s)</span>
              ) : null}
              <span className="doc-owner">Enviado por {doc.owner_name}</span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
