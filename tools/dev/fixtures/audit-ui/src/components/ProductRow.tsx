import React from 'react';

export default function ProductRow({ row }) {
  return (
    <tr>
      <td>{row.name}</td>
      <td><button onClick={() => select(row)}>Select</button></td>
    </tr>
  );
}
