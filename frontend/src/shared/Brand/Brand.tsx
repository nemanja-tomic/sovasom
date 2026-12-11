import mark from '@/design-system/sovasom-mark.svg';

export function Brand() {
  return (
    <div className="brand">
      <img src={mark} alt="" width={40} height={40} />
      SovaSom
    </div>
  );
}
