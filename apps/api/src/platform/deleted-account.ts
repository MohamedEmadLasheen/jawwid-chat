/**
 * PD-73 amendment: a record about a teacher outlives the account that wrote it or filed it. Its author, parent or child
 * is then an empty shell, and a screen names it with this label ("Deleted account"). One place, so the database
 * (chat._account_purge_core) and the API say the same words.
 */
export const DELETED_ACCOUNT_LABEL = 'حساب محذوف';

/** The author of an entry whose staff member was deleted completely (`author_erased`). */
export const DELETED_AUTHOR = Object.freeze({ id: '', name: DELETED_ACCOUNT_LABEL });
