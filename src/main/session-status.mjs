export function withStatusText(session) {
  let statusText = '상태 미확인';
  if (session.attention === 'approval') {
    statusText = session.waiting === 'confirmed' ? '승인 대기' : '승인 요청';
  } else if (session.attention === 'input') {
    statusText = session.waiting === 'confirmed' ? '입력 대기' : '입력 요청';
  } else if (session.attention === 'review') {
    statusText = '응답 종료 신호';
  } else if (session.execution === 'working') {
    statusText = '작업 중';
  } else if (session.execution === 'ended') {
    statusText = '세션 종료';
  } else if (session.execution === 'interrupted') {
    statusText = '작업 중단';
  }
  return { ...session, statusText };
}
