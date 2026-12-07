import { fetchLimits, updateLimit } from '../../services/limitService';

export default function Limits() {
  const load = () => fetchLimits('42');
  const save = () => updateLimit('42', 500);
  return <button onClick={save}>Save</button>;
}
