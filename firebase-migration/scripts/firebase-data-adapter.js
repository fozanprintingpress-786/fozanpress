// Staging-only adapter. Supply modular Firebase SDK functions in `sdk` so the
// application controls the pinned Firebase Web SDK version and bundling.
const COLLECTIONS = new Set(['sales', 'expenses', 'staff', 'items', 'shared_records']);
const EXCLUDED = new Set(['salary_payments', 'salary_advance']);

export function createFozanFirebaseAdapter({ auth, db, sdk }) {
  const requireCollection = name => {
    if (EXCLUDED.has(name) || !COLLECTIONS.has(name)) throw new Error(`Out-of-scope collection: ${name}`);
    return name;
  };
  let identity = null;
  const unsubscribeAuth = sdk.onAuthStateChanged(auth, async user => {
    identity = null;
    if (!user) return;
    const snap = await sdk.getDoc(sdk.doc(db, 'user_profiles', user.uid));
    if (!snap.exists()) throw new Error('No Firebase profile exists for the signed-in UID.');
    const profile = snap.data();
    if (profile.active !== true || !['admin', 'branch'].includes(profile.role)) throw new Error('Firebase profile is inactive or has an unsupported role.');
    if (profile.role === 'branch' && !['1', '2'].includes(String(profile.branch_id))) throw new Error('Branch profile must be assigned to branch "1" or "2".');
    identity = { uid: user.uid, role: profile.role, branchId: profile.role === 'admin' ? null : String(profile.branch_id) };
  });
  const current = () => {
    if (!identity) throw new Error('Wait for the Firebase profile to load after sign-in.');
    return identity;
  };
  const scopedQuery = (collection, orderField) => {
    requireCollection(collection);
    const user = current();
    const filters = user.role === 'branch' && collection !== 'items'
      ? [sdk.where('branch_id', '==', user.branchId)] : [];
    const clauses = [sdk.collection(db, collection), ...filters];
    if (orderField) clauses.push(sdk.orderBy(orderField, 'desc'));
    return sdk.query(...clauses);
  };
  return {
    signIn: (email, password) => sdk.signInWithEmailAndPassword(auth, email, password),
    sendPasswordReset: email => sdk.sendPasswordResetEmail(auth, email),
    signOut: () => sdk.signOut(auth),
    identity: current,
    async list(collection, orderField) {
      const snap = await sdk.getDocs(scopedQuery(collection, orderField));
      return snap.docs.map(item => ({ id: item.id, ...item.data() }));
    },
    watch(collection, orderField, callback, onError = console.error) {
      return sdk.onSnapshot(scopedQuery(collection, orderField), snap => callback(snap.docs.map(item => ({id: item.id, ...item.data()}))), onError);
    },
    async create(collection, id, data) {
      requireCollection(collection);
      const user = current();
      if (['staff', 'items'].includes(collection) && user.role !== 'admin') throw new Error('Only Admin can write staff or item records.');
      const payload = {...data};
      if (collection !== 'items') payload.branch_id = String(payload.branch_id ?? user.branchId);
      if (user.role === 'branch' && payload.branch_id !== user.branchId) throw new Error('Cannot create a record for another branch.');
      const ref = sdk.doc(db, collection, String(id));
      return sdk.runTransaction(db, async tx => {
        const existing = await tx.get(ref);
        if (existing.exists()) throw new Error(`Create conflict: ${collection}/${id} already exists.`);
        tx.set(ref, payload);
      });
    },
    async update(collection, id, data) {
      requireCollection(collection);
      const user = current();
      if (['staff', 'items'].includes(collection) && user.role !== 'admin') throw new Error('Only Admin can update staff or item records.');
      if (data.branch_id !== undefined && user.role === 'branch' && String(data.branch_id) !== user.branchId) throw new Error('Cannot move a record to another branch.');
      return sdk.updateDoc(sdk.doc(db, collection, String(id)), data);
    },
    async remove(collection, id) {
      requireCollection(collection);
      const user = current();
      if (['staff', 'items'].includes(collection) && user.role !== 'admin') throw new Error('Only Admin can delete staff or item records.');
      return sdk.deleteDoc(sdk.doc(db, collection, String(id)));
    },
    count(collection) { return sdk.getCountFromServer(scopedQuery(collection)); },
    dispose() { unsubscribeAuth(); identity = null; },
  };
}
