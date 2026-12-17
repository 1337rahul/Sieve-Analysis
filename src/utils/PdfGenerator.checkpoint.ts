// CHECKPOINT BACKUP CREATED AT 2026-08-26
// This file allows an instant 1-click or direct rollback to the stable baseline state.

import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { CalculatedSieveRow, ConformanceResult, TestDetails } from '../types';
import { classifyFM } from '../utils/calculations';

// @ts-ignore
export async function generatePdfReport(
  details: TestDetails,
  calculatedData: CalculatedSieveRow[],
  conformance: ConformanceResult[],
  fm: number,
  massBalanceStats: { total: number, diffValue: number, diffPercent: number, isValid: boolean }
) {
  const doc = new jsPDF('p', 'mm', 'a4');
  const pageWidth = doc.internal.pageSize.getWidth();
  let y = 15;

  // Helpers
  const addText = (text: string, x: number, lineY: number, size: number, font: 'normal'|'bold'|'italic' = 'normal', align: 'left'|'center'|'right' = 'left') => {
    doc.setFontSize(size);
    doc.setFont("helvetica", font);
    doc.text(text, x, lineY, { align });
  };

  // Header
  addText('SIEVE ANALYSIS TEST REPORT', pageWidth / 2, y, 16, 'bold', 'center');
  y += 6;
  addText('As per IS 2386 (Part I):1963 | IS 383:2016', pageWidth / 2, y, 10, 'normal', 'center');
  y += 5;
  doc.line(15, y, pageWidth - 15, y);
  y += 6;

  // Test Details Table
  const detailsData = [
    ['Project Name', details.projectName || '-', 'Date of Testing', details.dateOfTesting || '-'],
    ['Sample Ref / ID', details.sampleRef || '-', 'Tested By', details.testedBy || '-'],
    ['Source / Location', details.sourceLocation || '-', 'Checked By', details.checkedBy || '-'],
    ['Lab / Agency', details.labAgency || '-', 'Aggregate Type', details.aggregateType],
    ['Sample Weight (g)', details.sampleWeight.toString(), '', '']
  ];

  autoTable(doc, {
    startY: y,
    body: detailsData,
    theme: 'plain',
    styles: { fontSize: 9, cellPadding: 2, font: 'helvetica' },
    columnStyles: { 0: { fontStyle: 'bold', cellWidth: 35 }, 2: { fontStyle: 'bold', cellWidth: 35 } },
    margin: { left: 15, right: 15 }
  });

  y = (doc as any).lastAutoTable.finalY + 10;
  
  addText('1. SIEVE ANALYSIS DATA', 15, y, 11, 'bold');
  y += 4;

  const tableData = calculatedData.map(row => [
    row.label,
    row.weightRetained.toString(),
    row.percentRetained.toFixed(2),
    row.cumulativePercentRetained.toFixed(2),
    row.cumulativePercentPassing.toFixed(2)
  ]);

  autoTable(doc, {
    startY: y,
    head: [['IS Sieve', 'Wt. Retained (g)', '% Retained', 'Cumul. % Ret.', 'Cumul. % Pass.']],
    body: tableData,
    theme: 'grid',
    headStyles: { fillColor: [40, 40, 40], textColor: [255, 255, 255], fontSize: 9, halign: 'center' },
    bodyStyles: { fontSize: 9, halign: 'center' },
    margin: { left: 15, right: 15 }
  });

  y = (doc as any).lastAutoTable.finalY + 10;

  // Calculations Summary
  addText('2. CALCULATED RESULTS & CONFORMANCE', 15, y, 11, 'bold');
  y += 6;
  
  const cbBody = [
    ['Total Wt. Retained:', `${massBalanceStats.total} g`, 'Fineness Modulus:', fm.toFixed(2)],
    ['Mass Balance Diff:', `${massBalanceStats.diffValue} g (${massBalanceStats.diffPercent.toFixed(2)}%)`, 'FM Classification:', classifyFM(fm)],
  ];

  autoTable(doc, {
    startY: y,
    body: cbBody,
    theme: 'plain',
    styles: { fontSize: 9, cellPadding: 1, font: 'helvetica' },
    columnStyles: { 0: { fontStyle: 'bold' }, 2: { fontStyle: 'bold' } },
    margin: { left: 15, right: 15 }
  });
  
  y = (doc as any).lastAutoTable.finalY + 5;

  // Conformance Table if zones exist
  if (conformance.length > 0) {
    const headers = ['IS Sieve', 'Test Result', ...conformance.map(c => c.zoneName), 'Status'];
    const confBody = [];
    
    // Get unique sieves tested vs limits
    for (const row of calculatedData) {
      if (row.sieveSize === 'pan') continue;
      
      const rRow = [row.label, row.cumulativePercentPassing.toFixed(1)];
      let anyLimits = false;
      
      for (const zone of conformance) {
        const sr = zone.sieveResults[row.sieveSize as number];
        if (sr && sr.limit) {
          anyLimits = true;
          rRow.push(`${sr.limit[0]}-${sr.limit[1]}`);
        } else {
           rRow.push('-');
        }
      }
      
      // Status column (per sieve pass/fail overall)
      if (anyLimits) {
          confBody.push([...rRow, '']); // Will leave status empty per row usually, handled zone-wise
      }
    }
    
    // Append a "Zone Result" row
    const resultRow = ['OVERALL ZONE CONFORMANCE', ''];
    let finalPassingZone = 'None';
    for (const zone of conformance) {
      resultRow.push(zone.isPassing ? 'PASS' : 'FAIL');
      if (zone.isPassing && finalPassingZone === 'None') {
        finalPassingZone = zone.zoneName;
      }
    }
    resultRow.push(finalPassingZone);
    confBody.push(resultRow);

    autoTable(doc, {
      startY: y,
      head: [headers],
      body: confBody,
      theme: 'grid',
      headStyles: { fillColor: [60, 60, 60], fontSize: 8, halign: 'center' },
      bodyStyles: { fontSize: 8, halign: 'center' },
      willDrawCell: function(data: any) {
         if (data.row.index === confBody.length - 1) {
            doc.setFillColor(230, 230, 230);
            doc.setFont("helvetica", "bold");
         }
      },
      margin: { left: 15, right: 15 }
    });
    y = (doc as any).lastAutoTable.finalY + 10;
  }

  // Chart
  const chartCanvas = document.querySelector('#psd-chart-container canvas') as HTMLCanvasElement;
  if (chartCanvas) {
    try {
      // Direct high-fidelity canvas capture
      const tempCanvas = document.createElement('canvas');
      tempCanvas.width = chartCanvas.width;
      tempCanvas.height = chartCanvas.height;
      const ctx = tempCanvas.getContext('2d');
      if (ctx) {
        // Draw the dark background initially
        ctx.fillStyle = '#141820';
        ctx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
        ctx.drawImage(chartCanvas, 0, 0);

        // Transform pixels to map the dark dashboard aesthetic to a pristine, light-mode, black-and-white printing style
        const imgDataObj = ctx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);
        const data = imgDataObj.data;
        for (let i = 0; i < data.length; i += 4) {
          const r = data[i];
          const g = data[i + 1];
          const b = data[i + 2];

          // Check for dark background pixels (background is #141820)
          if (r < 35 && g < 40 && b < 50) {
            data[i] = 255;
            data[i + 1] = 255;
            data[i + 2] = 255;
          }
          // Check for the Test Sample line color (#f59e0b) -> map to bold charcoal/black for b/w printing layout
          else if (r > 230 && r <= 255 && g > 140 && g < 185 && b < 45) {
            data[i] = 15;
            data[i + 1] = 23;
            data[i + 2] = 42;
          }
          // Very bright white elements/text/labels -> map to dark slate/black
          else if (r > 210 && g > 210 && b > 210) {
            data[i] = 15;
            data[i + 1] = 23;
            data[i + 2] = 42;
          }
          // Mid-bright labels/legend texts -> map to dark grey/slate
          else if (r > 130 && g > 140 && b > 155) {
            data[i] = 30;
            data[i + 1] = 41;
            data[i + 2] = 59;
          }
          // Grid lines (#2d3748) -> map to clear, light gray gridlines
          else if (r < 65 && g < 75 && b < 90) {
            data[i] = 226;
            data[i + 1] = 232;
            data[i + 2] = 240;
          }
          // Zone curves -> make them moderately dark color lines that fit beautifully on a white background
          else {
            data[i] = Math.max(0, Math.min(255, 255 - (255 - r) * 0.45));
            data[i + 1] = Math.max(0, Math.min(255, 255 - (255 - g) * 0.45));
            data[i + 2] = Math.max(0, Math.min(255, 255 - (255 - b) * 0.45));
          }
        }
        ctx.putImageData(imgDataObj, 0, 0);
      }
      const imgData = tempCanvas.toDataURL('image/png');
      
      const imgWidth = pageWidth - 30;
      const imgHeight = (chartCanvas.height * imgWidth) / chartCanvas.width;
      
      if (y + imgHeight + 15 > 280) {
        doc.addPage();
        y = 20;
      }
      
      addText('3. PARTICLE SIZE DISTRIBUTION CURVE', 15, y, 11, 'bold');
      y += 6;
      
      doc.addImage(imgData, 'PNG', 15, y, imgWidth, imgHeight);
      y += imgHeight + 15;
    } catch (e) {
      console.error("Error capturing chart canvas directly", e);
    }
  } else {
    // Fallback to html2canvas capturing wrapper container in case canvas isn't accessible
    const chartEl = document.getElementById('psd-chart-container');
    if (chartEl) {
      try {
        const canvas = await html2canvas(chartEl, {
          scale: 2,
          backgroundColor: '#141820',
          onclone: (clonedDoc) => {
            // Clean <style> tags to avoid crashing on modern colour functions unsupported by html2canvas
            const styleTags = clonedDoc.getElementsByTagName('style');
            for (let i = 0; i < styleTags.length; i++) {
              const style = styleTags[i];
              if (style && style.textContent) {
                style.textContent = style.textContent
                  .replace(/oklch\([^)]+\)/g, '#1e293b')
                  .replace(/oklab\([^)]+\)/g, '#1e293b');
              }
            }

            // Clean up inline styles of all elements if they use oklch or oklab
            const allElements = clonedDoc.getElementsByTagName('*');
            for (let i = 0; i < allElements.length; i++) {
              const el = allElements[i] as HTMLElement;
              if (el && el.style) {
                const styleAttr = el.getAttribute('style');
                if (styleAttr && (styleAttr.includes('oklch') || styleAttr.includes('oklab'))) {
                  const cleaned = styleAttr
                    .replace(/oklch\([^)]+\)/g, '#1e293b')
                    .replace(/oklab\([^)]+\)/g, '#1e293b');
                  el.setAttribute('style', cleaned);
                }
              }
            }
          }
        });
        
        // Transform canvas output of html2canvas from dark dashboard styles to a printer-friendly light style
        const fallbackCtx = canvas.getContext('2d');
        if (fallbackCtx) {
          try {
            const imgDataObj = fallbackCtx.getImageData(0, 0, canvas.width, canvas.height);
            const data = imgDataObj.data;
            for (let i = 0; i < data.length; i += 4) {
              const r = data[i];
              const g = data[i + 1];
              const b = data[i + 2];
              
              if (r < 35 && g < 40 && b < 50) {
                data[i] = 255;
                data[i + 1] = 255;
                data[i + 2] = 255;
              } else if (r > 230 && r <= 255 && g > 140 && g < 185 && b < 45) {
                data[i] = 15;
                data[i + 1] = 23;
                data[i + 2] = 42;
              } else if (r > 210 && g > 210 && b > 210) {
                data[i] = 15;
                data[i + 1] = 23;
                data[i + 2] = 42;
              } else if (r > 130 && g > 140 && b > 155) {
                data[i] = 30;
                data[i + 1] = 41;
                data[i + 2] = 59;
              } else if (r < 65 && g < 75 && b < 90) {
                data[i] = 226;
                data[i + 1] = 232;
                data[i + 2] = 240;
              } else {
                data[i] = Math.max(0, Math.min(255, 255 - (255 - r) * 0.45));
                data[i + 1] = Math.max(0, Math.min(255, 255 - (255 - g) * 0.45));
                data[i + 2] = Math.max(0, Math.min(255, 255 - (255 - b) * 0.45));
              }
            }
            fallbackCtx.putImageData(imgDataObj, 0, 0);
          } catch (e) {
            console.error("Error modifying fallback canvas pixels", e);
          }
        }

        const imgData = canvas.toDataURL('image/png');
        
        // Calculate aspect ratio
        const imgWidth = pageWidth - 30;
        const imgHeight = (canvas.height * imgWidth) / canvas.width;
        
        // Check page break
        if (y + imgHeight + 15 > 280) {
          doc.addPage();
          y = 20;
        }
        
        addText('3. PARTICLE SIZE DISTRIBUTION CURVE', 15, y, 11, 'bold');
        y += 6;
        
        doc.addImage(imgData, 'PNG', 15, y, imgWidth, imgHeight);
        y += imgHeight + 15;
      } catch (e) {
        console.error("Error capturing chart via html2canvas fallback", e);
      }
    }
  }

  // Special Notes
  if (details.specialNotes && details.specialNotes.trim().length > 0) {
    const splitNotes = doc.splitTextToSize(details.specialNotes.trim(), pageWidth - 30);
    const notesHeight = splitNotes.length * 5;
    
    // Check page break
    if (y + notesHeight + 15 > 280) {
      doc.addPage();
      y = 20;
    }
    
    addText('4. SPECIAL NOTES / REMARKS', 15, y, 11, 'bold');
    y += 6;
    
    // Render notes in a light-grey callout box
    doc.setFillColor(245, 245, 245);
    doc.rect(15, y, pageWidth - 30, notesHeight + 6, 'F');
    doc.setDrawColor(200, 200, 200);
    doc.rect(15, y, pageWidth - 30, notesHeight + 6, 'S');
    
    doc.setFontSize(9);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(50, 50, 50);
    doc.text(splitNotes, 18, y + 5);
    doc.setTextColor(0, 0, 0); // reset color
    
    y += notesHeight + 12;
  }

  // Check page break for declaration
  if (y > 260) {
    doc.addPage();
    y = 20;
  }

  // Declaration
  doc.line(15, y, pageWidth - 15, y);
  y += 5;
  addText('DECLARATION:', 15, y, 9, 'bold');
  y += 5;
  addText('Results are based on the sample submitted. Testing performed in accordance with IS 2386 (Part I):1963.', 15, y, 9);
  y += 5;
  addText('Grading limits as per IS 383:2016.', 15, y, 9);
  
  y += 15;
  addText('_______________________', 30, y, 10);
  addText('_______________________', pageWidth - 70, y, 10);
  y += 5;
  addText('Tested By', 40, y, 9);
  addText('Checked By', pageWidth - 60, y, 9);

  // Download
  let filename = (details.sampleRef || 'Sample').replace(/[^a-z0-9]/gi, '_') + '_SieveAnalysis.pdf';
  doc.save(filename);
}
