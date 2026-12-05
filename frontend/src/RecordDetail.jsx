import { tr } from "./i18n";
import { useState } from 'react';
import { useData, Heading, Button, ErrorBox, Loading, amount, dateLabel, human, Table } from './ui';
import SellerSummary from './SellerSummary';
import { ProductImage } from './Attachments';
const fields = {
  products: ['brand', 'category', 'variant', 'sku', 'description', 'notes'],
  sellers: ['platform', 'contact', 'website', 'notes'],
  inventory: ['variant', 'unitNumber', 'ownershipStatus', 'condition', 'receivedOn', 'daysHeld', 'acquisitionCost', 'notes'],
  sales: ['saleDate', 'platform', 'buyer', 'salePrice', 'sellingFee', 'shippingFee', 'otherCost', 'totalAcquisitionCost', 'netProceeds', 'profit', 'notes']
};
const moneyFields = new Set(['acquisitionCost', 'salePrice', 'sellingFee', 'shippingFee', 'otherCost', 'totalAcquisitionCost', 'netProceeds', 'profit']);
const labels = {
  sku: 'SKU',
  unitNumber: 'Unit number',
  ownershipStatus: 'Ownership status',
  receivedOn: 'Received on',
  daysHeld: 'Days held',
  acquisitionCost: 'Acquisition cost',
  saleDate: 'Sale date',
  salePrice: 'Sale price',
  sellingFee: 'Selling fee',
  shippingFee: 'Shipping fee',
  otherCost: 'Other cost',
  totalAcquisitionCost: 'Acquisition cost',
  netProceeds: 'Net proceeds'
};
export default function RecordDetail({
  kind,
  id,
  go
}) {
  const [revision, setRevision] = useState(0),
    {
      data: r,
      error,
      loading
    } = useData(`/${kind}/${encodeURIComponent(id)}`, revision);
  return <><Button onClick={() => go(kind)}>{tr("Back to") + " "}{human(kind)}</Button>{loading ? <Loading /> : error ? <ErrorBox error={error} retry={() => setRevision(v => v + 1)} /> : r && <>
 <Heading title={r.name || r.productName || tr('Sale details')} description={r.archivedAt ? tr("Archived record") : r.voidedAt ? tr("Voided sale") : tr("Record details")} />
 <section className="panel padded">{kind === 'products' && <ProductImage id={r.imageAttachmentId} />}<dl className="record-details">{fields[kind].map(key => <div key={key}><dt>{tr(labels[key] || human(key))}</dt><dd>{r[key] == null || r[key] === '' ? tr("Not set") : moneyFields.has(key) ? amount(r[key], r.currency) : ['receivedOn', 'saleDate'].includes(key) ? dateLabel(r[key]) : ['ownershipStatus', 'condition'].includes(key) ? human(r[key]) : String(r[key])}</dd></div>)}</dl>
 {kind === 'inventory' && <div className="row-actions"><Button onClick={() => go('preorders/' + r.preorderId)}>{tr("Open preorder")}</Button><Button onClick={() => go('products/' + r.productId)}>{tr("Open product")}</Button>{r.activeSaleId && <Button onClick={() => go('sales/' + r.activeSaleId)}>{tr("Open sale")}</Button>}</div>}
 {kind === 'sellers' && <SellerSummary id={id} />}
 {kind === 'sales' && <Table items={r.units.map(u => ({
          ...u,
          id: u.unitId
        }))} columns={[{
          label: tr("Inventory unit"),
          render: u => <Button onClick={() => go('inventory/' + u.unitId)}>{tr("Open item")}</Button>
        }, {
          label: tr("Recorded acquisition cost"),
          money: true,
          render: u => amount(u.acquisitionCostSnapshot, r.currency)
        }]} />}
 </section></>}</>;
}
