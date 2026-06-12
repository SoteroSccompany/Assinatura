const LABELS = {
  pending: { text: 'Pendente', cls: 'badge-pending' },
  completed: { text: 'Concluído', cls: 'badge-completed' },
  cancelled: { text: 'Cancelado', cls: 'badge-cancelled' },
  signed: { text: 'Assinado', cls: 'badge-completed' },
  declined: { text: 'Recusado', cls: 'badge-cancelled' },
};

export default function StatusBadge({ status }) {
  const info = LABELS[status] || { text: status, cls: 'badge-pending' };
  return <span className={`badge ${info.cls}`}>{info.text}</span>;
}
